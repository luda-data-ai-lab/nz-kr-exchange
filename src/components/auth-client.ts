export async function authRequest<T>(url: string, body: Record<string, unknown> | FormData): Promise<T> {
  const response = await fetch(url, body instanceof FormData ? { method: "POST", body } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "INTERNAL_ERROR");
  return result as T;
}

export function authMessage(error: unknown, messages: Record<string, string>) {
  return error instanceof Error && Object.hasOwn(messages, error.message)
    ? messages[error.message] : messages.INTERNAL_ERROR;
}
