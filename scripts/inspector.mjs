import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const url = "http://127.0.0.1:8000";
const response = await fetch(url + "/api/eval/token", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ diet: "veg", city: "Bengaluru" }),
});
if (!response.ok) throw Error("Could not create isolated account");
const { token } = await response.json();
function inspect(method, ...args) {
  const result = spawnSync(
    process.execPath,
    [
      resolve(
        ".local/node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js",
      ),
      "--cli",
      url + "/mcp",
      "--transport",
      "http",
      "--header",
      "Authorization: Bearer " + token,
      "--method",
      method,
      ...args,
    ],
    {
      encoding: "utf8",
      timeout: 30000,
      env: {
        ...process.env,
        USERPROFILE: resolve(".local"),
        HOME: resolve(".local"),
      },
    },
  );
  if (result.status !== 0)
    throw Error(result.stderr.replaceAll(token, "[redacted]"));
  return JSON.parse(result.stdout);
}
const tools = inspect("tools/list").tools;
if (!tools.length || tools.some((t) => !t.inputSchema || !t.outputSchema))
  throw Error("Missing schema");
console.log(tools.length, "typed tools");
function call(name, ...fields) {
  const res = inspect(
    "tools/call",
    "--tool-name",
    name,
    ...(fields.length ? ["--tool-arg", ...fields] : []),
  );
  if (res.isError || !res.structuredContent) throw Error("Failed " + name);
  console.log("Passed", name);
  return res.structuredContent;
}
call("search_restaurants");
call("get_menu", "restaurant_id=R001");
call("add_to_cart", "dish_id=D0001");
if (call("view_cart").total_paise !== 34300) throw Error("Wrong total");
const preview = call("preview_order");
const { order } = call(
  "place_order",
  "confirmation_id=" + preview.confirmation_id,
);
const id = "order_id=" + order.order_id;
call("track_order", id);
if (call("cancel_order", id).status !== "CANCELLED")
  throw Error("Cancellation failed");
