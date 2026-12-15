const allowed = document.getElementById('allowed');
const lengths = document.getElementById('lengths');
allowed.onclick = () => lengths.showModal();
document.getElementById('closeLengths').onclick = () => lengths.close();
document.getElementById('doneLengths').onclick = () => lengths.close();

function refreshLengths() {
    const notes = getActiveNotes();
    allowed.textContent = '허용 음표 (' + notes.length + ')';
    for (const group of lengths.querySelectorAll('.lengthGroup')) {
        const all = !group.querySelector('[aria-pressed=false]');
        const button = group.previousElementSibling.querySelector('button');
        button.textContent = all ? '전체 해제' : '전체 선택';
        button.setAttribute('aria-label', group.getAttribute('aria-label') + ' ' + button.textContent);
    }
    const status = document.getElementById('lengthStatus');
    const valid = fillOptions(notes)[192].length > 0;
    status.classList.toggle('invalid', !valid);
    document.getElementById('doneLengths').disabled = !valid;
    status.textContent = valid ? notes.length + '개 선택 · 변경 사항은 자동 저장됩니다.'
        : notes.length ? '4박을 채우려면 일반 음표나 셋잇단음표를 추가하세요.'
        : '랜덤 생성에 사용할 음표를 하나 이상 선택하세요.';
}

document.getElementById('resetLengths').onclick = () => {
    for (const button of lengths.querySelectorAll('.noteCheck')) {
        button.setAttribute('aria-pressed', 'true');
    }
};
lengths.addEventListener('click', refreshLengths);

function beats(ticks) {
    let divisor = 48;
    while (ticks % divisor || 48 % divisor) divisor--;
    return (ticks % 48 ? (ticks / divisor) + '/' + (48 / divisor) : ticks / 48) + '박';
}
let showNoteNames = false;
function durationLabel(note) {
    return showNoteNames ? note.name + '분' : beats(note.value);
}

function setNotation(useNotes) {
    showNoteNames = useNotes;
    byId('beatMode').setAttribute('aria-pressed', !useNotes);
    byId('noteMode').setAttribute('aria-pressed', useNotes);
    for (const box of lengths.querySelectorAll('.noteCheck')) {
        const pattern = patterns.find(item => item.key === box.value);
        box.textContent = durationLabel(expandPattern(pattern)[0]);
    }
    renderDurations();
    if (active) selectNote(selected);
}

// Pattern values span the whole group. Playback uses individual note values.
const patterns = allNotes.map(n => ({...n, key:n.name, kind:'normal'}));
function togglePressed(event) {
    const button = event.currentTarget;
    button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') !== 'true');
}
document.getElementById('loop').onclick = togglePressed;

for (const [kind, title] of [['normal','일반'], ['triplet','셋잇단음표 · 3개씩'], ['dotted','점음표']]) {
    const heading = document.createElement('strong');
    heading.className = 'group';
    heading.textContent = title;
    const group = document.createElement('div');
    group.className = 'lengthGroup';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', title);
    const toggle = document.createElement('button');
    toggle.onclick = () => {
        const enable = !!group.querySelector('[aria-pressed=false]');
        for (const button of group.children) button.setAttribute('aria-pressed', enable);
    };
    heading.append(toggle);
    document.getElementById('lengthGroups').append(heading, group);
    for (const {name, value} of allNotes) {
        if (kind === 'triplet' && name === '2') continue;
        const key = kind === 'normal' ? name : kind + name;
        if (kind !== 'normal') {
            patterns.push({name, key, kind, value:value * (kind === 'triplet' ? 2 : 1.5)});
        }
        const button = document.createElement('button');
        button.className = 'noteCheck';
        button.value = key;
        button.setAttribute('aria-pressed', 'true');
        button.onclick = togglePressed;
        group.append(button);
    }
}

refreshLengths();

function expandPattern({name, value, kind}) {
    if (kind === 'triplet') {
        return [0,1,2].map(part => ({name, value:value / 3, part}));
    }
    return [{name, value, dotted:kind === 'dotted'}];
}

function noteLabel(note) {
    const prefix = note.dotted ? '점' : note.part != null ? '셋잇단 ' : '';
    return prefix + durationLabel(note) + (note.rest ? ' 쉼표' : showNoteNames ? '음표' : '');
}

function rhythmSymbol(note) {
    const flags = Math.max(0, Math.log2(Number(note.name)) - 2);
    if (note.rest) {
        if (note.name === '2') return '<rect x="-8" y="53" width="16" height="7"/>';
        if (note.name === '4') return '<path d="M-4 41 L6 53 L0 61 L6 68 Q-7 64 0 78 Q-14 64 1 65 L-6 57 L0 50 Z"/>';
        let rest = '<path d="M7 48 l-9 ' + (19 + (flags - 1) * 9) + '" stroke="currentColor" stroke-width="2"/>';
        for (let i = 0; i < flags; i++) {
            rest += `<path transform="translate(${-2*i} ${9*i})" d="M7 48 Q-4 58 -7 49 A3.6 3.6 0 1 1 0 50 Q3 51 7 48"/>`;
        }
        return rest;
    }
    let shape = `<ellipse cy="60" rx="7" ry="4.5" transform="rotate(-20 0 60)"
        stroke="currentColor" stroke-width="2" fill="${note.name === '2' ? 'none' : 'currentColor'}"/>
        <rect x="5.5" y="22" width="1.8" height="37"/>`;
    for (let i = 0; i < flags; i++) {
        shape += `<path transform="translate(6 ${22+i*7})" d="M0 0 C2 9 18 10 9 25 C13 12 2 14 0 8 Z"/>`;
    }
    return shape;
}

function updateScoreTitle(track, index) {
    const note = track.notes[index];
    byId('soundName').textContent = (note.rest ? '쉼표 해제 시 · ' : '소리 · ') + note.sample.name;
    byId('scoreTitle').textContent = track.name + ' · ' + (index + 1) + '번 선택 · ' + noteLabel(track.notes[index]);
}

function noteIcon(note) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', note.rest ? '-26 35 52 64' : '-21 14 52 64');
    svg.setAttribute('fill', 'currentColor');
    svg.innerHTML = rhythmSymbol(note);
    if (note.dotted) {
        const dot = document.createElementNS(svg.namespaceURI, 'circle');
        dot.setAttribute('cx', '14');
        dot.setAttribute('cy', '60');
        dot.setAttribute('r', '2.8');
        svg.append(dot);
    }
    return svg;
}

function updateEditor(track, selectedIndex) {
    updateScoreTitle(track, selectedIndex);
    byId('hint').textContent = track.notes[selectedIndex].part != null
        ? '길이는 세 음을 묶어서 변경해요. 소리와 쉼표는 한 음씩 바꿀 수 있어요.'
        : '';
}

function finishBar() {
    if (!session?.previous.size) return;
    session?.previous.clear();
    document.querySelectorAll('.pending').forEach(label => label.textContent = '');
}

// Only choose patterns whose remaining ticks can be filled exactly.
function fillOptions(allowedNotes) {
    const options = [[]];
    for (let ticks = 1; ticks <= 192; ticks++) {
        options.push(allowedNotes.filter(n => n.value === ticks ||
            (n.value < ticks && options[ticks - n.value].length)));
    }
    return options;
}

const warning = document.getElementById('randomWarning');
document.addEventListener('click', () => warning.hidden = true, true);
function randomize(targets) {
    const allowedNotes = getActiveNotes();
    const options = fillOptions(allowedNotes);
    if (!options[192].length) {
        lengths.showModal();
        return;
    }
    const editable = targets.filter(track => !track.locked);
    if (!editable.length) {
        warning.hidden = false;
        warning.textContent = '모든 트랙이 잠겨 있어요. 랜덤으로 바꿀 트랙의 잠금을 해제하세요.';
        return;
    }
    for (const track of editable) {
        // Keep the playing bar intact while editing and saving the next one.
        if (session && !session.previous.has(track)) session.previous.set(track, track.notes);
        const sounds = track.notes.filter(note => !note.rest);
        if (!sounds.length) sounds.push(track.notes[0]);
        const notes = [];
        let remaining = 192;
        while (remaining) {
            const choices = options[remaining];
            const note = choices[Math.floor(Math.random() * choices.length)];
            for (const hit of expandPattern(note)) {
                const {sample, volume, muted} = sounds[notes.length % sounds.length];
                notes.push({...hit, sample, volume, muted});
            }
            remaining -= note.value;
        }
        track.notes = notes;
    }
    const target = targets.length === 1 ? targets[0] : active;
    selectNote(editable.includes(target) ? 0 : selected, target);
    byId('hint').textContent = editable.length + '개 트랙 변경' +
        (session ? ' · 다음 마디부터 재생돼요.' : ' · 리듬 블록에서 직접 수정할 수 있어요.');
}

// Replace only the requested interval. Fill any unused tail with exact rests.
function writeNote(duration) {
    // Replace whole tuplets so edits never leave a partial bracket.
    const start = selected - (active.notes[selected].part || 0);
    let end = start;
    let covered = 0;
    while (covered < duration.value && end < active.notes.length) {
        const count = active.notes[end].part === 0 ? 3 : 1;
        for (let i = 0; i < count; i++) covered += active.notes[end++].value;
    }
    if (covered < duration.value) {
        byId('hint').textContent = '마디 끝을 넘어요. 더 짧은 길이를 선택하세요.';
        return;
    }
    const sample = active.notes[selected].sample;
    const insert = expandPattern(duration).map((hit, i) => ({
        ...hit, muted:!!active.notes[start + (hit.part || 0)]?.muted,
        volume:active.notes[start + (hit.part || 0)]?.volume ?? 100, sample:hit.part != null && active.notes[start+i]?.part === i ? active.notes[start+i].sample : sample,
        rest:byId('writeRest').getAttribute('aria-pressed') === 'true'
    }));
    let tail = covered - duration.value;
    for (const size of [...allNotes, {name:'64',value:3}]) {
        while (tail >= size.value) {
            insert.push({...size, sample: active.notes[end - 1].sample, rest:true});
            tail -= size.value;
        }
    }
    active.notes = [...active.notes.slice(0, start), ...insert, ...active.notes.slice(end)];
    selectNote(start);
}

const kindSelect = document.getElementById('kind');
function renderDurations() {
    const buttons = document.getElementById('durations');
    buttons.replaceChildren();
    for (const duration of patterns.filter(n => n.kind === kindSelect.value)) {
        const button = document.createElement('button');
        button.textContent = durationLabel(expandPattern(duration)[0]);
        button.onclick = () => writeNote(duration);
        buttons.append(button);
    }
}
kindSelect.onchange = renderDurations;
renderDurations();

const modes = document.querySelectorAll('.entryMode button');
for (const mode of modes) {
    mode.onclick = () => {
        for (const button of modes) button.setAttribute('aria-pressed', button === mode);
        byId('hint').textContent = '길이를 누르면 선택한 칸에 ' + mode.textContent + '를 입력합니다.';
    };
}

function clearBar(track) {
    if (!confirm(track.name + ' 한 마디를 쉼표로 채울까요?')) return;
    const sample = track.notes[track === active ? selected : 0].sample;
    track.notes = Array.from({length:4}, () => ({name:'4', value:48, rest:true, sample}));
    if (track !== active) byId('score').hidden = true;
    selectNote(0, track);
    byId('hint').textContent = '첫 칸부터 원하는 길이를 눌러 입력하세요.';
}
