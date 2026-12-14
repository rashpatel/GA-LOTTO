import { Router } from "express";
import nodemailer from "nodemailer";

const router = Router();

router.post("/send-email", async (req, res) => {
  const { to, subject, body, html } = req.body as {
    to?: string;
    subject?: string;
    body?: string;
    html?: string;
  };

  if (!to || !subject) {
    res.status(400).json({ ok: false, error: "Missing required fields: to, subject" });
    return;
  }

  const gmailUser = process.env.GMAIL_USER;
  const gmailPass = process.env.GMAIL_APP_PASSWORD;

  if (!gmailUser || !gmailPass) {
    req.log.error("GMAIL_USER or GMAIL_APP_PASSWORD env vars not set");
    res.status(500).json({ ok: false, error: "Email server not configured. Contact your administrator." });
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: gmailUser,
      pass: gmailPass,
    },
  });

  try {
    await transporter.sendMail({
      from: `"Scratch Counter" <${gmailUser}>`,
      to,
      subject,
      text: body ?? "",
      html: html ?? body ?? "",
    });
    req.log.info({ to, subject }, "Email sent successfully");
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    req.log.error({ err: message }, "Failed to send email");
    res.status(500).json({ ok: false, error: `Failed to send email: ${message}` });
  }
});

export default router;
