import 'dotenv/config';

async function runGeminiDiagnostic() {
  console.log("=== Gemini API Diagnostic Test ===");

  const apiKey = process.env.AI_TEXT_API_KEY?.trim();
  const model = process.env.AI_TEXT_MODEL?.trim() || "gemini-2.5-flash";

  console.log(`Configured Model: ${model}`);

  if (!apiKey) {
    console.error("Error: AI_TEXT_API_KEY is missing or empty in environment.");
    process.exit(1);
  }

  // Safely display key format without revealing the key
  const prefix = apiKey.slice(0, 3);
  console.log(`Key format: ${prefix}*** (length: ${apiKey.length})`);

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  console.log(`Target Endpoint: ${endpoint}`);
  console.log("Sending prompt: 'Say hello in one word.' using x-goog-api-key header...");

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: "Say hello in one word." }] }],
        generationConfig: {
          maxOutputTokens: 256,
          temperature: 0.2,
        },
      }),
    });

    console.log(`HTTP Status: ${res.status} ${res.statusText}`);

    let data;
    let validJson = false;
    try {
      data = await res.json();
      validJson = true;
    } catch (parseErr) {
      console.error("Valid JSON returned: false (Failed to parse response as JSON)");
    }

    if (validJson) {
      console.log("Valid JSON returned: true");
    }

    if (!res.ok) {
      if (res.status === 401) {
        console.error("Error (401): Unauthorized. The provided AI_TEXT_API_KEY is invalid.");
      } else if (res.status === 403) {
        console.error("Error (403): Forbidden. The API key does not have permission for the Generative Language API, or API is not enabled in Google Cloud Console.");
      } else if (res.status === 429) {
        console.error("Error (429): Rate limit exceeded or quota exhausted. Please check your Gemini quota.");
      } else {
        console.error(`Error (${res.status}): Request failed.`);
      }

      if (data?.error?.message) {
        console.error(`API Error Details: ${data.error.message}`);
      }
      process.exit(1);
    }

    const candidate = data?.candidates?.[0];
    const generatedText = candidate?.content?.parts?.[0]?.text?.trim();

    if (generatedText) {
      console.log("Text extracted successfully: true");
      console.log(`Generated Response: "${generatedText}"`);
      console.log("=== Gemini Diagnostic Test Passed ===");
    } else {
      console.error("Text extracted successfully: false (Response candidate was empty or missing content parts)");
      if (candidate?.finishReason) {
        console.error(`Finish Reason: ${candidate.finishReason}`);
      }
      process.exit(1);
    }
  } catch (netErr) {
    console.error("Network Error: Failed to reach Gemini API endpoint:", netErr.message || netErr);
    process.exit(1);
  }
}

runGeminiDiagnostic();
