import os
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from backend.commerce import operations

hosts = os.getenv("ALLOWED_HOSTS", "localhost:*,127.0.0.1:*,localhost,127.0.0.1").split(
    ","
)
if render_host := os.getenv("RENDER_EXTERNAL_HOSTNAME"):
    hosts.append(render_host)

server = FastMCP(
    "Twiggy Genie",
    stateless_http=True,
    json_response=True,
    streamable_http_path="/mcp",
    transport_security=TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=hosts,
        allowed_origins=["https://" + h for h in hosts]
        + ["http://" + h for h in hosts],
    ),
)
for fn in operations:
    server.add_tool(fn, structured_output=True)
transport = server.streamable_http_app()
