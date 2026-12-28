export async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  let result
  try {
    result = await response.json()
  } catch {
    throw new Error('O servidor retornou uma resposta inválida.')
  }
  if (!response.ok) {
    const error = new Error(result.error || 'Não foi possível concluir a solicitação.')
    error.status = response.status
    error.code = result.code
    throw error
  }
  return result
}
