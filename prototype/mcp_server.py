import os,httpx
from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.server import Context
from mcp.server.transport_security import TransportSecuritySettings
mcp=FastMCP('Twiggy',host='0.0.0.0',port=8001,stateless_http=True,json_response=True,transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,allowed_hosts=['localhost:*','127.0.0.1:*','mcp:*']))
async def call(ctx:Context,method,path,**kw):
    request=ctx.request_context.request
    token=request.headers.get('authorization','') if request else ''
    async with httpx.AsyncClient(base_url=os.getenv('COMMERCE_URL','http://localhost:8000'),headers={'Authorization':token}) as c:
        r=await c.request(method,path,**kw); r.raise_for_status(); return r.json()
@mcp.tool()
async def search_dishes(ctx:Context,q:str='',budget:int=1000000,vegetarian:bool=False)->list:
    return await call(ctx,'GET','/dishes/search',params={'q':q,'budget':budget,'vegetarian':vegetarian})
@mcp.tool()
async def search_restaurants(ctx:Context,q:str='')->list: return await call(ctx,'GET','/restaurants',params={'q':q})
@mcp.tool()
async def get_restaurant_menu(ctx:Context,rid:str)->list: return await call(ctx,'GET',f'/restaurants/{rid}/menu')
@mcp.tool()
async def get_user_profile(ctx:Context)->dict: return await call(ctx,'GET','/users/me')
@mcp.tool()
async def get_cart(ctx:Context)->dict: return await call(ctx,'GET','/cart')
@mcp.tool()
async def set_cart_item(ctx:Context,dish_id:str,quantity:int)->dict: return await call(ctx,'POST','/cart/items',json={'dish_id':dish_id,'quantity':quantity})
@mcp.tool()
async def get_checkout_summary(ctx:Context)->dict: return await call(ctx,'POST','/cart/checkout')
@mcp.tool()
async def get_order_history(ctx:Context)->list: return await call(ctx,'GET','/orders')
if __name__=='__main__': mcp.run(transport='streamable-http')
