import { proxyTo } from "@/lib/vetting-proxy";

export async function GET() {
  return proxyTo("/v1/config", { method: "GET" });
}
