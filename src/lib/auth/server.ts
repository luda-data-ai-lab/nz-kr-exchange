import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionCookie } from "./http";
import { authService, AuthError } from "./service";

export async function currentToken() {
  return (await cookies()).get(sessionCookie)?.value;
}

export const currentUser = cache(async () => {
  const token = await currentToken();
  if (!token) return null;
  try {
    return await authService().me(token);
  } catch (error) {
    if (error instanceof AuthError) return null;
    throw error;
  }
});

export const currentAdmin = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (user.role !== "ADMIN") redirect("/");
  return user;
});
