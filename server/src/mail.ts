import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export type SendMail = (m: Mail) => Promise<void>;

/**
 * SMTP mailer configured by env:
 *   SMTP_URL   e.g. smtps://user:pass@smtp.example.com:465
 *   MAIL_FROM  e.g. "Pomotask <no-reply@example.com>"
 * Without SMTP_URL the message is printed to the console (development).
 */
export function createMailer(env = process.env): SendMail {
  if (!env.SMTP_URL) {
    return async (m) => {
      console.log(`[mail] (SMTP_URL not set) to=${m.to} subject=${m.subject}\n${m.text}`);
    };
  }
  const transport = nodemailer.createTransport(env.SMTP_URL);
  const from = env.MAIL_FROM ?? 'Pomotask <no-reply@localhost>';
  return async (m) => {
    await transport.sendMail({ from, ...m });
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function resetEmail(link: string): Omit<Mail, 'to'> {
  return {
    subject: 'Pomotask – Đặt lại mật khẩu',
    text: `Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu Pomotask.\n\nMở liên kết sau trong vòng 1 giờ để đặt mật khẩu mới:\n${link}\n\nNếu không phải bạn, hãy bỏ qua email này.`,
    html: `<p>Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu Pomotask.</p><p><a href="${esc(link)}">Đặt mật khẩu mới</a> (liên kết có hiệu lực trong 1 giờ).</p><p>Nếu không phải bạn, hãy bỏ qua email này.</p>`,
  };
}

/** Self-contained reset page served by the sync server (no external assets). */
export function resetPage(token: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Đặt lại mật khẩu – Pomotask</title>
<style>
body{font-family:-apple-system,"Segoe UI",Roboto,sans-serif;background:#f4f4f6;color:#2b2b30;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}
form{background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.12);padding:24px;width:min(100%,360px)}
h1{font-size:18px;margin:0 0 16px}label{display:block;font-size:12px;color:#6b6b75;margin:10px 0 4px}
input{width:100%;box-sizing:border-box;height:40px;border:1px solid #e7e7ec;border-radius:8px;padding:0 10px;font-size:15px}
button{width:100%;height:42px;margin-top:18px;border:0;border-radius:8px;background:#f05b4b;color:#fff;font-size:15px;cursor:pointer}
#msg{min-height:18px;font-size:13px;margin-top:10px;color:#f05b4b}#msg.ok{color:#2f9e5b}
</style></head><body>
<form id="f"><h1>Đặt lại mật khẩu</h1>
<label for="a">Mật khẩu mới (6–18 ký tự)</label><input id="a" type="password" autocomplete="new-password" required minlength="6" maxlength="18">
<label for="b">Nhập lại mật khẩu mới</label><input id="b" type="password" autocomplete="new-password" required>
<button type="submit">Lưu mật khẩu</button><div id="msg" role="alert"></div></form>
<script>
const token=${JSON.stringify(token)};const f=document.getElementById('f'),m=document.getElementById('msg');
f.addEventListener('submit',async e=>{e.preventDefault();const a=document.getElementById('a').value,b=document.getElementById('b').value;m.className='';
if(a.length<6||a.length>18){m.textContent='Mật khẩu phải có 6–18 ký tự.';return}if(a!==b){m.textContent='Hai mật khẩu không khớp.';return}
const r=await fetch('auth/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token,password:a})}).catch(()=>null);
if(r&&r.ok){m.className='ok';m.textContent='Đã đặt lại mật khẩu. Hãy đăng nhập lại trong ứng dụng.';f.querySelector('button').disabled=true}
else m.textContent='Liên kết không hợp lệ hoặc đã hết hạn.'});
</script></body></html>`;
}
