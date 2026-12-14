const byId = id => document.getElementById(id);
const category = byId('category');
const query = byId('query');
const apply = byId('apply');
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

function trigger(sample, time) {
    const source = audioCtx.createBufferSource();
    source.buffer = buffers.get(sample);
    const gain = audioCtx.createGain();
    gain.gain.value = 0.55;
    source.connect(gain).connect(audioCtx.destination);
    currentSources.add(source);
    source.onended = () => currentSources.delete(source);
    source.start(time);
    return source;
}

function stopPlayback() {
    clearTimeout(session?.timer);
    session = null;
    for (const source of currentSources) source.stop();
    currentSources.clear();
    play.textContent = '재생';
}

async function playMeasure() {
    if (session) return stopPlayback();
    const run = {};
    session = run;
    play.textContent = '정지';
    try {
        await Promise.all(currentMeasure.map(note => load(note.sample)));
    } catch {
        if (session === run) {
            stopPlayback();
            message.textContent = '샘플을 불러오지 못했어요. 다시 재생해 주세요.';
        }
        return;
    }
    if (session !== run) return;
    let next = audioCtx.currentTime + 0.04;
    let index = 0;
    function schedule() {
        const now = audioCtx.currentTime;
        if (next < now) next = now;
        while (next < now + 0.1) {
            if (index === currentMeasure.length) {
                if (!byId('loop').checked) {
                    run.timer = setTimeout(stopPlayback, (next - now) * 1000);
                    return;
                }
                index = 0;
            }
            const note = currentMeasure[index++];
            trigger(note.sample, next);
            next += note.value * 60 / (48 * Number(bpmRange.value));
        }
        run.timer = setTimeout(schedule, 25);
    }
    schedule();
}

function selectNote(index) {
    selected = index;
    apply.textContent = (index + 1) + '번에 적용';
    byId('result').replaceChildren(...currentMeasure.map((note, i) => {
        const button = document.createElement('button');
        const label = document.createElement('small');
        label.textContent = (i + 1) + ' · ' + note.name + '분음표';
        button.append(label, note.sample.name);
        button.setAttribute('aria-pressed', i === selected);
        button.onclick = () => {
            selectNote(i);
            byId('result').children[i].focus();
        };
        return button;
    }));
}

async function audition(sample) {
    candidate = sample;
    preview?.stop();
    apply.disabled = true;
    message.textContent = sample.name + ' 불러오는 중…';
    for (const button of byId('bank').children) {
        button.setAttribute('aria-pressed', button.dataset.url === sample.url);
    }
    try {
        await load(sample);
        if (candidate !== sample) return;
        preview = trigger(sample, audioCtx.currentTime);
        apply.disabled = false;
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
apply.onclick = () => {
    currentMeasure[selected].sample = candidate;
    selectNote(selected);
    message.textContent = (selected + 1) + '번에 ' + candidate.name + ' 적용 완료';
};
renderBank();
generateMeasure();
