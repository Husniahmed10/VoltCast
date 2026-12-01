const backend = process.env.FASTAPI_URL || "http://127.0.0.1:8000";

type RouteContext = { params: Promise<{ endpoint: string }> };

function unavailable() {
  return Response.json(
    { detail: "The forecast service is unavailable. Try again in a moment." },
    { status: 503 },
  );
}

async function forward(request: Request, endpoint: string) {
  try {
    const response = await fetch(new URL(`/api/${endpoint}`, backend), {
      method: request.method,
      headers: request.method === "POST" ? { "Content-Type": "application/json" } : undefined,
      body: request.method === "POST" ? await request.text() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const contentType = response.headers.get("content-type");
    if (!contentType?.includes("application/json") || [502, 503, 504].includes(response.status)) {
      await response.body?.cancel();
      return unavailable();
    }
    return new Response(response.body, {
      status: response.status,
      headers: { "Content-Type": contentType },
    });
  } catch {
    return unavailable();
  }
}

export async function GET(request: Request, { params }: RouteContext) {
  const { endpoint } = await params;
  if (endpoint === "model" || endpoint === "health") return forward(request, endpoint);
  return Response.json({ detail: "Route not found." }, { status: 404 });
}

export async function POST(request: Request, { params }: RouteContext) {
  const { endpoint } = await params;
  if (endpoint === "predict") return forward(request, endpoint);
  return Response.json({ detail: "Route not found." }, { status: 404 });
}
