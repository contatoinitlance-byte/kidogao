export async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const responseText = await response.text()
  let result
  try {
    result = responseText ? JSON.parse(responseText) : {}
  } catch {
    throw new Error(
      `A API não retornou JSON (HTTP ${response.status}). Verifique se o servidor Node está ativo e se a rota ${path} está encaminhada para ele.`,
    )
  }
  if (!response.ok) {
    const error = new Error(result.error || 'Não foi possível concluir a solicitação.')
    error.status = response.status
    error.code = result.code
    throw error
  }
  return result
}
