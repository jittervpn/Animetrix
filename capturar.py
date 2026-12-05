# Capturas reales de la app (modo app, tamaño de celular) para el video promocional.
import asyncio, base64, sys
from playwright.async_api import async_playwright
UA = ('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/131.0.0.0 Mobile Safari/537.36 AnimetrixApp/1.2.50 AnimetrixCine/1')
BASE = 'https://www.animetrix.lat/'
INIT = ("try{localStorage.setItem('ax_welcomed','true');localStorage.setItem('ax_visits','3');"
        "sessionStorage.setItem('ax_intro','1')}catch(e){}")
def out(name, data):
    b = base64.b64encode(data).decode()
    for i in range(0, len(b), 50000): print(f'IMG {name} {b[i:i+50000]}')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 360, 'height': 780}, device_scale_factor=3, user_agent=UA,
                                  is_mobile=True, has_touch=True, locale='es-419')
        await ctx.add_init_script(INIT)
        pg = await ctx.new_page()
        async def shot(name, full=False):
            await pg.wait_for_timeout(2500)
            out(name, await pg.screenshot(type='jpeg', quality=92, full_page=full))
        await pg.goto(BASE, wait_until='networkidle', timeout=60000); await pg.wait_for_timeout(4000)
        await shot('inicio'); await shot('inicio-largo', full=True)
        for ruta, n in [('#/anime', 'anime'), ('#/peliculas', 'peliculas'), ('#/series', 'series')]:
            await pg.goto(BASE + ruta, wait_until='networkidle'); await shot(n)
        await pg.goto(BASE + '#/anime', wait_until='networkidle'); await pg.wait_for_timeout(2000)
        link = await pg.query_selector('a[href^="#/titulo/"]')
        if link:
            await link.click(); await pg.wait_for_load_state('networkidle'); await shot('titulo')
            await pg.mouse.wheel(0, 900); await shot('titulo-episodios')
        # La intro animada de la app (logo), como al abrirla por primera vez
        ctx2 = await b.new_context(viewport={'width': 360, 'height': 780}, device_scale_factor=3, user_agent=UA, is_mobile=True)
        await ctx2.add_init_script("try{localStorage.setItem('ax_welcomed','true')}catch(e){}")
        p2 = await ctx2.new_page(); await p2.goto(BASE, wait_until='domcontentloaded')
        for i, t in enumerate([600, 700, 700]):
            await p2.wait_for_timeout(t); out(f'intro{i}', await p2.screenshot(type='jpeg', quality=92))
        await b.close()
asyncio.run(main())
