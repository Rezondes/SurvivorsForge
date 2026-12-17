import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { fail, json, readOnly, sameOrigin } from "@/server/auth";

// Bind each legacy proof to a browser that deliberately started the transfer.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  if (!process.env.ASB_TRANSFER_PUBLIC_KEY || !process.env.NEXT_PUBLIC_TRANSFER_ORIGIN) return fail(503, "Transfers are disabled.");
  const challenge = randomBytes(32).toString("hex");
  (await cookies()).set("asb_transfer", challenge, {
    path: "/asbuilder/api/handoff", httpOnly: true, sameSite: "strict",
    secure: process.env.NODE_ENV === "production", maxAge: 300,
  });
  return json({ challenge });
}
