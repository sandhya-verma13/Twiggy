import os,asyncio,json,sys
from pymongo import AsyncMongoClient,ReplaceOne
async def main():
    db=AsyncMongoClient(os.getenv('MONGO_URI','mongodb://localhost:27017/?replicaSet=rs0')).twiggy
    data=json.load(open(sys.argv[1]))
    for name in ['restaurants','dishes']:
        rows=data[name]
        if rows: await db[name].bulk_write([ReplaceOne({'_id':r['_id']},r,upsert=True) for r in rows])
    await db.dishes.create_index('restaurant_id')
asyncio.run(main())
