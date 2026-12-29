export function formData(values) {
  const data = new FormData()
  for (const [name, value] of Object.entries(values)) {
    if (value !== null && value !== undefined) data.append(name, value)
  }
  return data
}
