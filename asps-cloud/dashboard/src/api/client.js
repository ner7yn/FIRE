const apiBase = import.meta.env.DEV ? "https://backend-asps.turtton.ru" : "";

export async function apiRequest(token, path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }

  if (!response.ok) {
    const error = new Error(result.message || "Не удалось выполнить запрос");
    error.status = response.status;
    throw error;
  }

  return result;
}

export async function login(loginName, password) {
  const response = await fetch(`${apiBase}/api/dashboard/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: loginName, password })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "Не удалось войти");
  return result;
}
