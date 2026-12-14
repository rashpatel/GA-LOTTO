const EMAILJS_SERVICE_ID  = "service_90mk2z8";
const EMAILJS_TEMPLATE_ID = "template_hg3jd3a";
const EMAILJS_PUBLIC_KEY  = "1jbu64NKJVrDPfOsp";

export async function sendEmailJS(params: {
  to_email: string;
  subject: string;
  message: string;
}): Promise<void> {
  const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id:  EMAILJS_SERVICE_ID,
      template_id: EMAILJS_TEMPLATE_ID,
      user_id:     EMAILJS_PUBLIC_KEY,
      template_params: params,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => res.status.toString());
    throw new Error(text || `EmailJS error ${res.status}`);
  }
}
