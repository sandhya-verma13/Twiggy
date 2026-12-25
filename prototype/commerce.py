import os, time, uuid
from fastapi import FastAPI, Depends, HTTPException, Header
from pydantic import BaseModel, Field
from pymongo import AsyncMongoClient
from argon2 import PasswordHasher
import jwt
app=FastAPI(title='Twiggy Commerce')
db=AsyncMongoClient(os.getenv('MONGO_URI','mongodb://localhost:27017/?replicaSet=rs0')).twiggy
secret=os.environ['JWT_SECRET']; ph=PasswordHasher()
def fail(code,msg): raise HTTPException(code,msg)
def uid(): return uuid.uuid4().hex
async def auth(authorization:str=Header()):
    try: return jwt.decode(authorization.removeprefix('Bearer '),secret,algorithms=['HS256'])['sub']
    except Exception: fail(401,'Invalid token')
class Credentials(BaseModel):
    email:str
    password:str=Field(min_length=8,max_length=128)
@app.post('/auth/register')
async def register(x:Credentials):
    from pymongo.errors import DuplicateKeyError
    try: await db.users.insert_one({'_id':x.email.lower(),'password':ph.hash(x.password),'preferences':[]})
    except DuplicateKeyError: fail(409,'Account exists')
    return {'registered':True}
@app.post('/auth/login')
async def login(x:Credentials):
    u=await db.users.find_one({'_id':x.email.lower()})
    try:
        if not u or not ph.verify(u['password'],x.password): raise ValueError()
    except Exception: fail(401,'Invalid credentials')
    return {'token':jwt.encode({'sub':u['_id'],'exp':int(time.time())+3600},secret,algorithm='HS256')}
@app.get('/users/me')
async def profile(u=Depends(auth)): return await db.users.find_one({'_id':u},{'password':0})
@app.get('/restaurants')
async def restaurants(q:str='',u=Depends(auth)):
    import re
    return await db.restaurants.find({'name':{'$regex':re.escape(q),'$options':'i'}}).limit(50).to_list(50)
@app.get('/restaurants/{rid}/menu')
async def menu(rid:str,u=Depends(auth)): return await db.dishes.find({'restaurant_id':rid,'available':True}).limit(100).to_list(100)
@app.get('/dishes/search')
async def search(q:str='',budget:int=1000000,vegetarian:bool=False,u=Depends(auth)):
    import re
    f={'name':{'$regex':re.escape(q),'$options':'i'},'price':{'$lte':budget},'available':True}
    if vegetarian: f['vegetarian']=True
    return await db.dishes.find(f).limit(30).to_list(30)
@app.get('/cart')
async def cart(u=Depends(auth)): return await db.carts.find_one({'_id':u}) or {'items':{},'version':0}
class Item(BaseModel):
    dish_id:str=Field(pattern=r'^[a-zA-Z0-9_-]+$')
    quantity:int=Field(ge=0,le=20)
@app.post('/cart/items')
async def item(x:Item,u=Depends(auth)):
    d=await db.dishes.find_one({'_id':x.dish_id,'available':True})
    if not d and x.quantity: fail(404,'Dish unavailable')
    op={'$inc':{'version':1}}
    if x.quantity: op['$set']={f'items.{x.dish_id}':x.quantity}
    else: op['$unset']={f'items.{x.dish_id}':''}
    await db.carts.update_one({'_id':u},op,upsert=True)
    return await cart(u)
async def quote(u,session=None):
    c=await db.carts.find_one({'_id':u},session=session) or {}
    items=[]
    for did,n in c.get('items',{}).items():
        d=await db.dishes.find_one({'_id':did,'available':True},session=session)
        if not d: fail(409,'Dish unavailable')
        items.append({'dish_id':did,'name':d['name'],'restaurant_id':d['restaurant_id'],'price':d['price'],'quantity':n})
    if not items: fail(400,'Empty cart')
    if len({i['restaurant_id'] for i in items})!=1: fail(409,'Choose one restaurant')
    return {'items':items,'version':c['version'],'total':sum(i['price']*i['quantity'] for i in items)+3000}
@app.post('/cart/checkout')
async def checkout(u=Depends(auth)): return await quote(u)
class Order(BaseModel):
    version:int
    total:int
    address:str=Field(min_length=5,max_length=500)
    idempotency_key:str=Field(min_length=8,max_length=100)
    confirmed:bool
@app.post('/orders')
async def order(x:Order,u=Depends(auth)):
    if not x.confirmed: fail(400,'Confirmation required')
    key=u+':'+x.idempotency_key
    async with db.client.start_session() as s:
        async def txn(s):
            old=await db.orders.find_one({'_id':key},session=s)
            if old: return old
            q=await quote(u,s)
            if q['version']!=x.version or q['total']!=x.total: fail(409,'Quote changed')
            o={'_id':key,'user_id':u,**q,'address':x.address,'status':'placed','created_at':int(time.time())}
            await db.orders.insert_one(o,session=s)
            await db.carts.update_one({'_id':u},{'$set':{'items':{}},'$inc':{'version':1}},session=s)
            return o
        return await s.with_transaction(txn)
@app.get('/orders')
async def orders(u=Depends(auth)): return await db.orders.find({'user_id':u}).sort('created_at',-1).limit(50).to_list(50)
@app.get('/orders/{oid}')
async def status(oid:str,u=Depends(auth)):
    o=await db.orders.find_one({'_id':oid,'user_id':u})
    if not o: fail(404,'Order not found')
    return o
@app.post('/orders/{oid}/cancel')
async def cancel(oid:str,u=Depends(auth)):
    r=await db.orders.update_one({'_id':oid,'user_id':u,'status':{'$in':['placed','confirmed']}},{'$set':{'status':'cancelled'}})
    if not r.modified_count: fail(409,'Cannot cancel')
    return {'status':'cancelled'}
from fastapi.middleware.cors import CORSMiddleware
app.add_middleware(CORSMiddleware,allow_origins=['http://localhost:8002'],allow_methods=['GET','POST'],allow_headers=['Authorization','Content-Type'])
