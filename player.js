const byId = id => document.getElementById(id);
const category = byId('category');
const query = byId('query');
const apply = byId('apply');
const picker = byId('picker');
const message = byId('message');
const play = byId('play');
let selected = 0;
let candidate;
let preview;
let audioCtx;
let session;
const loads = new Map();
const buffers = new Map();
const currentSources = new Set();

async function load(sample) {
    audioCtx ??= new AudioContext();
    await audioCtx.resume();
    if (!loads.has(sample)) {
        const pending = fetch(sample.url)
            .then(response => {
                if (!response.ok) throw Error(response.status);
                return response.arrayBuffer();
            })
            .then(data => audioCtx.decodeAudioData(data))
            .then(buffer => buffers.set(sample, buffer))
            .catch(error => {
                loads.delete(sample);
                throw error;
            });
        loads.set(sample, pending);
    }
    await loads.get(sample);
}

function bindPercent(input, slider) {
    input.onfocus = () => input.select();
    input.onkeydown = event => {
        if (event.key === 'Enter') input.blur();
    };
    input.oninput = () => {
        if (input.value === '') return;
        slider.value = input.value;
        slider.oninput();
    };
    input.onblur = () => input.value = slider.value;
}
const noteVolume = byId('noteVolume');
bindPercent(byId('noteLevel'), noteVolume);
const hitLevels = new Map();
function hitGain(note) {
    return note?.muted ? 0 : 0.55 * (note?.volume ?? 100) / 100;
}
noteVolume.oninput = () => {
    const note = active.notes[selected];
    note.volume = Number(noteVolume.value);
    byId('noteLevel').value = note.volume;
    updateHitLevel(note);
};

function updateHitLevel(note) {
    for (const hit of hitLevels.values()) {
        if (hit.note === note) hit.gain.setTargetAtTime(hitGain(note), audioCtx.currentTime, 0.005);
    }
}

function trigger(sample, time, output = audioCtx.destination, note) {
    const source = audioCtx.createBufferSource();
    source.buffer = buffers.get(sample);
    const gain = audioCtx.createGain();
    gain.gain.value = hitGain(note);
    if (note) hitLevels.set(source, {note, gain:gain.gain});
    source.connect(gain).connect(output);
    currentSources.add(source);
    source.onended = () => {
        currentSources.delete(source);
        hitLevels.delete(source);
    };
    source.start(time);
    return source;
}

function stopPlayback() {
    clearTimeout(session?.timer);
    finishBar();
    session = null;
    for (const source of currentSources) source.stop();
    currentSources.clear();
    hitLevels.clear();
    play.textContent = '재생';
}

async function playMeasure() {
    if (session) return stopPlayback();
    const run = {previous: new Map()};
    session = run;
    play.textContent = '정지';
    try {
        await Promise.all(tracks.flatMap(track => track.notes.map(note => load(note.sample))));
    } catch {
        if (session === run) {
            stopPlayback();
            message.textContent = '샘플을 불러오지 못했어요. 다시 재생해 주세요.';
        }
        return;
    }
    if (session !== run) return;
    for (const track of tracks) connectTrack(track);
    let next = audioCtx.currentTime + 0.04;
    let index = 0;
    function schedule() {
        const now = audioCtx.currentTime;
        if (next < now) next = now;
        while (next < now + 0.1) {
            if (index === 192) {
                if (byId('loop').getAttribute('aria-pressed') !== 'true') {
                    run.timer = setTimeout(stopPlayback, (next - now) * 1000);
                    return;
                }
                finishBar();
                index = 0;
            }
            // One shared 48-tick-per-beat clock keeps every lane on the same bar.
            for (const track of tracks) {
                let start = 0;
                for (const note of run.previous.get(track) || track.notes) {
                    if (start === index && !note.rest) trigger(note.sample, next, track.gain, note);
                    start += note.value;
                }
            }
            index++;
            next += 60 / (48 * Number(bpmRange.value));
        }
        run.timer = setTimeout(schedule, 25);
    }
    schedule();
}

function makeTrack(name, sound, pattern) {
    const sample = samples.find(s => s.name === sound);
    const notes = Array.from(pattern, hit => ({
        name: String(pattern.length), value: 192 / pattern.length, sample, rest: hit === '-'
    }));
    return {name, notes, muted:false, volume:70};
}

const tracks = [
    makeTrack('킥', 'Kick 2', 'xxxx'),
    makeTrack('클랩', 'Clap 1', '-x-x'),
    makeTrack('하이햇', 'Hat 2', '-x-x-x-x'),
    makeTrack('베이스', 'Bass A2', 'x--x--x-x----x--')
];
let active = tracks[0];
let serial = 4;
let master;

function connectTrack(track) {
    if (!master) {
        master = audioCtx.createDynamicsCompressor();
        master.connect(audioCtx.destination);
    }
    if (!track.gain) {
        track.gain = audioCtx.createGain();
        track.gain.connect(master);
    }
    updateGain(track);
}

function updateGain(track) {
    if (track.gain) track.gain.gain.setTargetAtTime(
        track.muted ? 0 : track.volume / 100, audioCtx.currentTime, 0.005
    );
}

function selectNote(index, track = active) {
    selected = index;
    active = track;
    const score = byId('score');
    const remove = byId('remove');
    if (!track) score.hidden = true;
    byId('empty').hidden = !!track;
    play.disabled = byId('export').disabled = document.querySelector('.create-btn').disabled = !track;
    apply.disabled = !track || !buffers.has(candidate);
    byId('add').disabled = tracks.length >= 8;
    if (!track) {
        stopPlayback();
        byId('park').append(score, remove);
        byId('result').replaceChildren();
        return;
    }
    byId('muteNote').setAttribute('aria-pressed', !!track.notes[index].muted);
    byId('muteNote').textContent = track.notes[index].muted ? '음표 음소거 해제' : '음표 음소거';
    noteVolume.value = track.notes[index].volume ?? 100;
    byId('noteLevel').value = noteVolume.value;
    byId('rest').textContent = track.notes[index].rest ? '쉼표 해제' : '쉼표로 변경';

    const offsets = new Map([...document.querySelectorAll('.lane')].map(lane => [lane.track, lane.scrollLeft]));
    byId('result').replaceChildren(...tracks.map(renderTrack));
    byId('result').querySelector('section.active').append(score);
    score.parentElement.querySelector('.track-heading').append(remove);
    updateEditor(track, index);
    for (const lane of document.querySelectorAll('.lane')) {
        lane.scrollLeft = offsets.get(lane.track) || 0;
    }
    const strip = score.parentElement.querySelector('.lane');
    const item = strip.querySelector('[aria-pressed=true]').getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    if (item.left < bounds.left || item.right > bounds.right) {
        strip.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
    }
}

function renderTrack(track) {
    const row = byId('row').content.firstElementChild.cloneNode(true);
    row.classList.toggle('active', track === active);
    const title = row.querySelector('.title');
    title.textContent = track.name;
    const shuffle = row.querySelector('.shuffle');
    const lock = row.querySelector('.lock');
    shuffle.disabled = !!track.locked;
    lock.setAttribute('aria-pressed', !!track.locked);
    lock.textContent = track.locked ? '잠금 해제' : '잠금';
    lock.onclick = () => {
        track.locked = !track.locked;
        selectNote(selected);
    };
    shuffle.onclick = () => randomize([track]);
    row.querySelector('.clearBar').onclick = () => clearBar(track);
    if (session?.previous.has(track)) row.querySelector('.pending').textContent = '다음 마디부터';
    title.onclick = () => selectNote(0, track);
    const input = row.querySelector('.rename');
    const edit = row.querySelector('.editName');
    function finishRename() {
        track.name = input.value.trim() || track.name;
        title.textContent = title.title = track.name;
        input.hidden = true;
        title.hidden = false;
        edit.textContent = '이름 변경';
        if (active === track) {
            updateScoreTitle(track, selected);
        }
        saveProject();
    }
    title.title = track.name;
    edit.onmousedown = event => event.preventDefault();
    edit.onclick = () => {
        if (!input.hidden) return finishRename();
        input.value = track.name;
        title.hidden = true;
        input.hidden = false;
        edit.textContent = '완료';
        input.select();
    };
    input.onblur = () => {
        if (!input.hidden) finishRename();
    };
    input.onkeydown = event => {
        if (event.isComposing) return;
        if (event.key === 'Escape') input.value = track.name;
        if (event.key === 'Enter' || event.key === 'Escape') {
            finishRename();
            edit.focus();
        }
    };
    const mute = row.querySelector('.muteTrack');
    const volume = row.querySelector('.controls input[type=range]');
    row.classList.toggle('mutedTrack', track.muted);
    mute.setAttribute('aria-pressed', !!track.muted);
    mute.onclick = () => {
        track.muted = !track.muted;
        mute.setAttribute('aria-pressed', track.muted);
        row.classList.toggle('mutedTrack', track.muted);
        updateGain(track);
    };
    const level = row.querySelector('.percent');
    bindPercent(level, volume);
    volume.value = track.volume;
    level.value = track.volume;
    volume.oninput = () => {
        track.volume = Number(volume.value);
        level.value = track.volume;
        updateGain(track);
    };
    renderInstruments(row, track);
    const lane = row.querySelector('.lane');
    lane.track = track;
    track.notes.forEach((note, i) => {
        const button = document.createElement('button');
        const label = document.createElement('small');
        label.textContent = durationLabel(note);
        button.setAttribute('aria-label', (i + 1) + '번 ' + noteLabel(note) +
            (note.rest ? '' : ' · ' + note.sample.name));
        if (note.part != null) button.dataset.part = note.part;
        button.append(noteIcon(note));
        button.append(label, note.rest ? '쉼표' : note.sample.name);
        button.style.flexGrow = note.value;
        button.classList.toggle('silent', !!note.rest);
        button.classList.toggle('mutedNote', !!note.muted);
        if (note.muted) button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · 음소거');
        button.setAttribute('aria-pressed', track === active && i === selected);
        button.setAttribute('aria-controls', 'score');
        button.setAttribute('aria-expanded', track === active && i === selected && !byId('score').hidden);
        button.onclick = () => {
            const panel = byId('score');
            panel.hidden = track === active && i === selected && !panel.hidden;
            selectNote(i, track);
            const laneTop = panel.previousElementSibling.getBoundingClientRect().top;
            if (laneTop < header.offsetHeight || (!panel.hidden && panel.getBoundingClientRect().bottom > innerHeight)) {
                window.scrollBy(0, laneTop - header.offsetHeight - 10);
            }
            byId('result').querySelector('.lane [aria-pressed=true]').focus({preventScroll:true});
        };
        lane.append(button);
    });
    return row;
}

byId('muteNote').onclick = () => {
    const note = active.notes[selected];
    note.muted = !note.muted;
    updateHitLevel(note);
    selectNote(selected);
    byId('muteNote').focus({preventScroll:true});
};
byId('rest').onclick = () => {
    const note = active.notes[selected];
    note.rest = !note.rest;
    selectNote(selected);
};
byId('firstTrack').onclick = () => byId('add').click();
byId('add').onclick = () => {
    const track = makeTrack('트랙 ' + ++serial, 'Kick 2', '--------');
    // Reuse a loaded sound even when the original kick track was removed.
    if (active) track.notes.forEach(note => note.sample = active.notes[selected].sample);
    tracks.push(track);
    if (session) connectTrack(track);
    selectNote(0, track);
};
byId('remove').onclick = () => {
    if (!confirm(active.name + ' 트랙을 삭제할까요?')) return;
    active.gain?.disconnect();
    const index = tracks.indexOf(active);
    tracks.splice(index, 1);
    selectNote(0, tracks[index] || tracks[index - 1] || null);
};

async function audition(sample) {
    const id = ++requestId;
    byId("discard").hidden = !sample.id;
    candidate = sample;
    preview?.stop();
    apply.disabled = true;
    message.textContent = sample.name + ' 불러오는 중…';
    for (const button of byId('bank').children) {
        button.setAttribute('aria-pressed', button.dataset.url === sample.url);
    }
    try {
        await load(sample);
        if (id !== requestId || candidate !== sample || !picker.open) return;
        preview = trigger(sample, audioCtx.currentTime);
        apply.disabled = apply.hidden || !active;
        message.textContent = sample.group + ' · ' + sample.name;
    } catch {
        if (candidate === sample) message.textContent = '샘플을 불러오지 못했어요. 다시 선택해 주세요.';
    }
}

function renderBank() {
    const matches = samples.filter(s =>
        (!category.value || s.group === category.value) &&
        (s.group + ' ' + s.name).toLowerCase().includes(query.value.trim().toLowerCase()));
    byId('bank').replaceChildren(...matches.map(sample => {
        const button = document.createElement('button');
        button.textContent = '▶ ' + sample.name;
        button.dataset.url = sample.url;
        button.setAttribute('aria-pressed', candidate === sample);
        button.onclick = () => audition(sample);
        return button;
    }));
    if (!matches.length) byId('bank').textContent = '검색 결과가 없어요.';
    byId('bank').scrollTop = 0;
}

category.add(new Option('전체 ' + samples.length + '개', ''));
for (const group of new Set(samples.map(s => s.group))) category.add(new Option(group, group));
category.onchange = query.oninput = renderBank;
play.onclick = playMeasure;
function openPicker(track = null) {
    const previewOnly = !track;
    if (track && track !== active) selectNote(0, track);
    byId('pickerTitle').textContent = previewOnly ? '악기 목록' : '악기 추가';
    byId('targetNote').textContent = previewOnly ? '악기 미리 듣기 · 내 녹음 관리' : track.name + ' · ' + (selected + 1) + '번에 적용';
    category.value = query.value = '';
    message.textContent = '악기를 눌러 미리 들어보세요.';
    candidate = null;
    apply.hidden = previewOnly;
    apply.disabled = true;
    renderBank();
    picker.showModal();
}
byId('browse').onclick = () => openPicker();

const recentLimit = 10;
function renderInstruments(row, track) {
    track.recent = (track.recent ?? [...new Set(track.notes.map(n => n.sample))]).slice(0, recentLimit);
    row.querySelector('.openSounds').onclick = () => openPicker(track);
    const list = row.querySelector('.recent');
    for (const sample of track.recent) {
        const button = document.createElement('button');
        button.textContent = sample.name;
        button.setAttribute('aria-pressed', active === track && track.notes[selected].sample === sample);
        button.onclick = () => useSample(track, track === active ? selected : 0, sample);
        list.append(button);
    }
}

let requestId = 0;
async function useSample(track, index, sample) {
    const id = ++requestId;
    const note = track.notes[index];
    try {
        await load(sample);
    } catch {
        if (id === requestId) alert('악기를 불러올 수 없습니다.');
        return;
    }
    if (id !== requestId || !tracks.includes(track) || track.notes[index] !== note || !samples.includes(sample)) return;
    Object.assign(note, {sample, rest:false});
    track.recent = [sample, ...track.recent.filter(s => s !== sample)].slice(0, recentLimit);
    selectNote(index, track);
    saveProject();
}

apply.onclick = () => {
    if (apply.hidden || !candidate) return;
    useSample(active, selected, candidate);
    picker.close();
};
byId('cancelSound').onclick = () => picker.close();
picker.onclose = () => {
    candidate = null;
    preview?.stop();
    byId('discard').hidden = true;
    if (recorder?.state === 'recording') recorder.stop();
};
renderBank();
byId('collapse').onclick = () => {
    byId('score').hidden = true;
    const button = byId('result').querySelector('.lane [aria-pressed=true]');
    button.setAttribute('aria-expanded', 'false');
    button.focus();
};
byId('beatMode').onclick = () => setNotation(false);
byId('noteMode').onclick = () => setNotation(true);
setNotation(false);

const header = document.querySelector('header');
new ResizeObserver(() => {
    document.documentElement.style.setProperty('--header-height', header.offsetHeight + 'px');
}).observe(header);
