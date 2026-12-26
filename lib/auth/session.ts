import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import prisma from "@/lib/db/prisma";

const COOKIE_NAME = "social_ai_session";
const SECRET = new TextEncoder().encode(
  process.env.AUTH_SECRET || "social-ai-default-auth-secret-super-key-2026"
);

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  role: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(SECRET);
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET);
    return payload as unknown as SessionPayload;
  } catch (error) {
    return null;
  }
}

export async function setSessionCookie(payload: SessionPayload) {
  const token = await signSession(payload);
  const cookieStore = cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60, // 7 days
  });
  return token;
}

export async function clearSessionCookie() {
  const cookieStore = cookies();
  cookieStore.delete(COOKIE_NAME);
}

export async function getSession(): Promise<SessionPayload | null> {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySession(token);
  } catch {
    return null;
  }
}

export async function getCurrentUser() {
  const session = await getSession();
  if (!session?.userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: {
      memberships: {
        include: {
          workspace: true,
        },
      },
    },
  });

  return user;
}

export async function getCurrentWorkspaceLite(workspaceIdOverride?: string) {
  const session = await getSession();
  if (!session) return null;

  const targetId = workspaceIdOverride || session.workspaceId;

  const member = await prisma.workspaceMember.findFirst({
    where: {
      workspaceId: targetId,
      userId: session.userId,
    },
    include: {
      workspace: true,
    },
  });

  if (!member) return null;
  return {
    ...member.workspace,
    currentUserRole: member.role,
  };
}

export async function getCurrentWorkspace(workspaceIdOverride?: string) {
  const session = await getSession();
  if (!session) return null;

  const targetId = workspaceIdOverride || session.workspaceId;

  // Verify membership
  const member = await prisma.workspaceMember.findFirst({
    where: {
      workspaceId: targetId,
      userId: session.userId,
    },
    include: {
      workspace: {
        include: {
          businessProfile: true,
          brandKit: true,
          socialAccounts: true,
        },
      },
    },
  });

  if (!member) return null;
  return {
    ...member.workspace,
    currentUserRole: member.role,
  };
}
