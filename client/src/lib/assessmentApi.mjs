export async function readAssessmentApiResponse(response) {
  const responseText = await response.text();
  let result = null;
  try {
    result = responseText ? JSON.parse(responseText) : null;
  } catch {
    if (response.ok) throw new Error("The assessment service returned an unreadable response.");
  }
  if (!response.ok) {
    const message = typeof result?.error === "string" ? result.error.trim() : "";
    throw new Error(message || `The assessment action could not be completed (HTTP ${response.status}).`);
  }
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("The assessment service returned an incomplete response.");
  }
  return result;
}
