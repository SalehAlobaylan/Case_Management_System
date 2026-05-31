export interface JWTPayload {
  id: string; // user ID (UUID)
  email: string;
  role: string;
  orgId: number; // organization ID
  museum?: boolean; // read-only museum/demo session
  iat?: number;
  exp?: number;
}

export function createTokenPayload(
  user: {
    id: string;
    email: string;
    role: string;
    organizationId: number;
  },
  opts?: { museum?: boolean }
): Omit<JWTPayload, "iat" | "exp"> {
  const payload: Omit<JWTPayload, "iat" | "exp"> = {
    id: user.id,
    email: user.email,
    role: user.role,
    orgId: user.organizationId,
  };

  if (opts?.museum) {
    payload.museum = true;
  }

  return payload;
}
