const allowed = document.getElementById('allowed');
const lengths = document.getElementById('lengths');
function toggleLengths(open) {
    lengths.hidden = !open;
    allowed.setAttribute('aria-expanded', String(open));
}
allowed.onclick = () => toggleLengths(lengths.hidden);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !lengths.hidden) {
        toggleLengths(false);
        allowed.focus();
    }
});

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
        stroke="currentColor" stroke-width="2" fill="${note.name === '2' ? '#f6f5ff' : 'currentColor'}"/>
        <rect x="5.5" y="22" width="1.8" height="37"/>`;
    for (let i = 0; i < flags; i++) {
        shape += `<path transform="translate(6 ${22+i*7})" d="M0 0 C2 9 18 10 9 25 C13 12 2 14 0 8 Z"/>`;
    }
    return shape;
}

function drawScore(track, selectedIndex) {
    const staff = byId('staff');
    const width = Math.max(300, Math.min(800, staff.clientWidth), 64 + track.notes.length * 38);
    const step = (width - 60) / track.notes.length;
    byId('scoreTitle').textContent = track.name + ' · 한 마디';
    const lines = [40,50,60,70,80].map(y => 'M4 ' + y + ' H' + (width-5)).join(' ');
    staff.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="108" fill="currentColor">
        <path d="${lines} M4 40 V80 M${width-9} 40 V80" stroke="currentColor" opacity=".65"/>
        <rect x="${width-6}" y="40" width="3" height="40"/>
        <text x="18" y="58" font-family="serif" font-weight="bold" font-size="23">4<tspan x="18" dy="20">4</tspan></text>
        ${track.notes.map((note,i) => `<g transform="translate(${48+(i+.5)*step} 0)"
            role="button" tabindex="0" aria-pressed="${i===selectedIndex}">
            <rect x="${-step/2}" width="${step}" height="106" fill="transparent"/>
            ${i===selectedIndex ? '<rect x="-16" y="12" width="35" height="82" rx="8" fill="#946aff" opacity=".25"/>' : ''}
            ${rhythmSymbol(note)}
        </g>`).join('')}
    </svg>`;
    staff.querySelectorAll('g').forEach((symbol,i) => {
        const note = track.notes[i];
        symbol.setAttribute('aria-label', (i+1)+'번 '+note.name+'분'+(note.rest?'쉼표':'음표'));
        symbol.onclick = () => selectNote(i);
        symbol.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                selectNote(i);
                staff.querySelectorAll('g')[i].focus();
            }
        };
    });
}

function finishBar() {
    session?.previous.clear();
    document.querySelectorAll('.pending').forEach(label => label.textContent = '');
}

function randomize(targets) {
    const allowedNotes = getActiveNotes();
    if (!allowedNotes.length) {
        toggleLengths(true);
        byId('hint').textContent = '랜덤에 허용할 음표를 하나 이상 선택하세요.';
        return;
    }
    const editable = targets.filter(track => !track.locked);
    if (!editable.length) {
        byId('hint').textContent = '모든 트랙이 잠겨 있어요. 랜덤으로 바꿀 트랙의 잠금을 해제하세요.';
        return;
    }
    toggleLengths(false);
    for (const track of editable) {
        // Keep the playing bar intact while editing and saving the next one.
        if (session && !session.previous.has(track)) session.previous.set(track, track.notes);
        const sounds = track.notes.filter(note => !note.rest).map(note => note.sample);
        if (!sounds.length) sounds.push(track.notes[0].sample);
        const notes = [];
        let remaining = 192;
        while (remaining) {
            const choices = allowedNotes.filter(note => note.value <= remaining);
            const note = choices[Math.floor(Math.random() * choices.length)];
            notes.push({...note, sample: sounds[notes.length % sounds.length]});
            remaining -= note.value;
        }
        track.notes = notes;
    }
    const target = targets.length === 1 ? targets[0] : active;
    selectNote(editable.includes(target) ? 0 : selected, target);
    byId('hint').textContent = editable.length + '개 트랙 변경' +
        (session ? ' · 다음 마디부터 재생돼요.' : ' · 악보에서 직접 수정할 수 있어요.');
}

// Replace only the requested interval. Fill any unused tail with exact rests.
function writeNote(duration) {
    let end = selected;
    let covered = 0;
    while (covered < duration.value && end < active.notes.length) {
        covered += active.notes[end++].value;
    }
    if (covered < duration.value) {
        byId('hint').textContent = '마디 끝을 넘어요. 더 짧은 길이를 선택하세요.';
        return;
    }
    const sample = active.notes[selected].sample;
    const insert = [{...duration, sample, rest: byId('writeRest').checked}];
    let tail = covered - duration.value;
    for (const size of allNotes) {
        while (tail >= size.value) {
            insert.push({...size, sample: active.notes[end - 1].sample, rest:true});
            tail -= size.value;
        }
    }
    active.notes.splice(selected, end - selected, ...insert);
    const last = selected + 1 === active.notes.length;
    selectNote(last ? selected : selected + 1);
    byId('staff').querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest', inline:'nearest'});
    byId('hint').textContent = last ? '한 마디를 채웠어요.' : '다음 위치를 선택했어요. 길이를 눌러 계속 입력하세요.';
}

for (const duration of allNotes) {
    const button = document.createElement('button');
    button.textContent = duration.name + '분';
    button.onclick = () => writeNote(duration);
    document.getElementById('durations').append(button);
}
document.getElementById('clearBar').onclick = () => {
    if (!confirm(active.name + ' 한 마디를 쉼표로 채울까요?')) return;
    const sample = active.notes[selected].sample;
    active.notes = Array.from({length:4}, () => ({name:'4', value:48, rest:true, sample}));
    selectNote(0);
    byId('hint').textContent = '첫 칸부터 원하는 길이를 눌러 입력하세요.';
};
