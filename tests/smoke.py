"""Run with python tests/smoke.py (requires Python Playwright and Chromium)."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
import wave

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).resolve().parents[1]), **kwargs)

    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=which('chromium'), args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    page.set_default_timeout(7000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    wait, js, tap = page.wait_for_function, page.evaluate, page.tap
    wait('canSave')
    assert js('getActiveNotes().length === 14 && !byId("bank").childElementCount')
    for width in (320, 390, 768, 1280, 390):
        page.set_viewport_size({'width': width, 'height': 844})
        assert js('document.body.scrollWidth <= innerWidth && header.scrollWidth <= innerWidth')
    page.route('**/assets/**', lambda route: route.abort())
    tap('#play')
    wait('!warning.hidden && !session')
    page.unroute('**/assets/**')
    page.reload()
    wait('canSave')
    js('window.originalRow = document.querySelector("section.active")')
    tap('section:nth-child(2) .lane button')
    assert js('active === tracks[1] && originalRow.isConnected')
    assert page.locator('.lane [aria-pressed=true]').count() == 1
    assert page.locator('section.active #score').is_visible()
    tap('#durations button:nth-child(4)')
    assert js('selected === 0 && !active.notes[0].rest && active.notes[0].value === 12')
    tap('#muteNote')
    page.fill('#noteLevel', '61')
    page.reload()
    wait('canSave')
    assert js('active === tracks[1] && active.notes[0].muted && active.notes[0].volume === 61')
    tap('#allowed')
    tap('.group button')
    tap('#noteMode')
    tap('#doneLengths')
    page.reload()
    wait('canSave')
    assert js('showNoteNames && getActiveNotes().length === 9')
    tap('#play')
    wait('hitLevels.size > 0')
    tap('.create-btn')
    assert js('tracks.every(t => t.notes.reduce((a,n)=>a+n.value,0) === 192)')
    wait('session && !session.previous.size')
    tap('#play')
    tap('#add')
    tap('.active .openSounds')
    page.fill('#query', 'Kick')
    tap('#record')
    wait('recorder?.state === "recording"')
    page.wait_for_timeout(800)
    tap('#record')
    wait('candidate?.id && !apply.disabled')
    tap('#apply')
    wait('!!active.notes[0].sample.id')
    page.reload()
    wait('canSave')
    assert js('!!active.notes[0].sample.id')
    tap('#export')
    with page.expect_download() as pending:
        tap('#download')
    with wave.open(str(pending.value.path())) as wav:
        assert (wav.getnchannels(), wav.getframerate(), wav.getnframes()) == (2, 44100, 88200)
        assert any(wav.readframes(88200))
    tap('#closeMix')
    while js('tracks.length'):
        tap('#remove')
    page.reload()
    wait('canSave')
    assert page.is_visible('#empty') and page.is_disabled('#play')
    tap('#firstTrack')
    assert js('tracks.length === 1')
    js("""() => {
        const data = JSON.parse(localStorage.getItem(projectKey));
        data.tracks[0].notes[0].value = 0;
        localStorage.setItem(projectKey, JSON.stringify(data));
    }""")
    page.reload()
    wait('!studio.inert')
    assert js('!canSave && tracks.length === 4')
    tap('#add')
    assert js('JSON.parse(localStorage.getItem(projectKey)).tracks[0].notes[0].value === 0')
    assert not errors, errors
    browser.close()
    server.shutdown()
    print('Mobile editing, playback, recording, WAV and recovery passed')
