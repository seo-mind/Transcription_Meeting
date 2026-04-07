import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8888";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await params;

  try {
    // Read full body as ArrayBuffer to avoid streaming issues
    const body = await request.arrayBuffer();
    const contentType = request.headers.get("content-type") || "";

    const res = await fetch(
      `${BACKEND_URL}/api/v1/projects/${projectId}/meetings/upload`,
      {
        method: "POST",
        headers: {
          "content-type": contentType,
        },
        body: Buffer.from(body),
      }
    );

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (error) {
    console.error("Upload proxy error:", error);
    return NextResponse.json(
      { detail: String(error) },
      { status: 500 }
    );
  }
}
