# One-off helper that writes the offline HTML pages using the shared <head> from auth.html.
head = open('public/auth.html').read().split('<body')[0].replace('<meta name="robots" content="noindex">\n', '')


def page(fname, title, attr, body):
    h = head.replace('<title>เข้าสู่ระบบ | สอบติด.ไทย</title>', f'<title>{title} | สอบติด.ไทย</title>\n<meta name="robots" content="noindex">')
    open('public/' + fname, 'w').write(h + f'''<body data-page="{attr}">
<div class="aurora" aria-hidden="true"><span></span><span></span><span></span></div>
<header id="app-header"></header>
<main id="main" class="container">
{body}
</main>
<footer id="app-footer"></footer>
<nav id="app-tabbar" aria-label="เมนูหลัก"></nav>
<script type="module" src="/js/app.js?v=1"></script>
</body>
</html>
''')


page('offline.html', 'ออฟไลน์อยู่', 'offline', '''  <div class="empty" style="padding:70px 16px">
    <div style="font-size:4.5rem">📡</div>
    <h1>ตอนนี้ไม่มีอินเทอร์เน็ต</h1>
    <p class="muted">แต่ยังฝึกข้อสอบที่ดาวน์โหลดไว้ได้นะ ระบบจะบันทึกผลให้เมื่อกลับมาออนไลน์</p>
    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
      <a class="btn btn--primary btn--glow" href="/exam-offline.html">📝 ฝึกข้อสอบออฟไลน์</a>
      <a class="btn btn--ghost" href="/">ลองใหม่</a>
    </div>
  </div>''')
page('exam-offline.html', 'ฝึกข้อสอบออฟไลน์', 'exam-offline', '''  <div id="offline-root" style="max-width:760px;margin:0 auto;padding-top:16px"></div>''')
