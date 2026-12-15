const recordButton = byId('record');
const micStatus = byId('micStatus');
const saved = byId('saved');
const studio = document.querySelector('body > div');
const projectKey = 'rhythm.project.v1';
const recordingsGroup = '내 녹음';
let db;
let canSave = false;

function saveProject() {
    if (!canSave) return;
    const project = {
        tracks: tracks.map(({name, volume, muted, locked, notes, recent}) => ({
            recent: recent.map(s => s.id || s.url),
            name, volume, muted, locked,
            notes: notes.map(({sample, ...note}) => ({...note, sound: sample.id || sample.url}))
        })),
        serial, selected, showNoteNames, active: tracks.indexOf(active),
        bpm: bpmRange.value, loop: byId('loop').getAttribute('aria-pressed') === 'true',
        lengths: getActiveNotes().map(n => n.key)
    };
    try {
        localStorage.setItem(projectKey, JSON.stringify(project));
        saved.textContent = '이 브라우저에 자동 저장됨';
    } catch {
        saved.textContent = '자동 저장 실패 · 브라우저 저장 공간과 권한을 확인하세요.';
    }
}

function restoreProject() {
    const data = JSON.parse(localStorage.getItem(projectKey));
    if (!data) return;
    const library = new Map(samples.map(s => [s.id || s.url, s]));
    const restored = data.tracks.map(track => ({
        ...track,
        recent: track.recent?.map(id => library.get(id)).filter(Boolean),
        notes: track.notes.map(({sound, ...note}) => {
            const sample = library.get(sound);
            if (!sample) throw Error('Missing sample');
            return {...note, sample};
        })
    }));
    if (restored.length && !restored[data.active]?.notes[data.selected]) throw Error('Invalid project');
    tracks.splice(0, tracks.length, ...restored);
    serial = data.serial;
    bpmRange.value = data.bpm;
    updateBpmLabel();
    byId('loop').setAttribute('aria-pressed', data.loop);
    for (const box of document.querySelectorAll('.noteCheck')) {
        box.setAttribute('aria-pressed', data.lengths.includes(box.value));
    }
    selectNote(data.selected, tracks[data.active] || null);
    setNotation(data.showNoteNames === true);
    refreshLengths();
}

function openRecordings() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('rhythm.audio', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('clips', {keyPath:'id'});
        request.onerror = request.onblocked = reject;
        request.onsuccess = () => resolve(request.result);
    });
}

function clips(method, ...args) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('clips', method === 'getAll' ? 'readonly' : 'readwrite');
        const request = tx.objectStore('clips')[method](...args);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = reject;
    });
}

function addClip({id, name, blob}) {
    const sample = {id, name, group: recordingsGroup, url: URL.createObjectURL(blob)};
    samples.unshift(sample);
    category.options[0].text = '전체 ' + samples.length + '개';
    return sample;
}

async function initStudio() {
    studio.inert = true;
    try {
        db = await openRecordings();
        const stored = await clips('getAll');
        category.add(new Option(recordingsGroup, recordingsGroup), 1);
        stored.forEach(addClip);
        renderBank();
        if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder) {
            recordButton.disabled = false;
        } else micStatus.textContent = '녹음은 HTTPS 또는 localhost에서 지원되는 브라우저로 이용하세요.';
    } catch {
        micStatus.textContent = '녹음 저장소를 열 수 없어요. 브라우저 저장 권한을 확인하세요.';
    }
    try {
        restoreProject();
        canSave = true;
        saved.textContent = '자동 저장 켜짐 · 이 브라우저에만 저장';
        studio.addEventListener('input', saveProject);
        studio.addEventListener('change', saveProject);
        studio.addEventListener('click', event => {
            if (event.composedPath().some(el => el.matches?.('#lengths, #loop, #result, #editor, .create-btn, #add, #remove, #apply, #rest'))) saveProject();
        });
    } catch {
        saved.textContent = '복원 실패 · 기존 작업 보호를 위해 자동 저장을 껐어요. 저장 권한을 확인하고 다시 로드하세요.';
        recordButton.disabled = true;
        byId('discard').disabled = true;
    } finally {
        studio.inert = false;
    }
}

let recorder;
recordButton.onclick = async () => {
    if (recorder) {
        if (recorder.state === 'recording') recorder.stop();
        return;
    }
    recordButton.disabled = true;
    micStatus.textContent = '마이크 권한 확인 중…';
    let stream;
    let timer;
    function release() {
        clearInterval(timer);
        stream?.getTracks().forEach(track => track.stop());
        recordButton.textContent = '● 녹음 시작';
        recorder = null;
    }
    try {
        stream = await navigator.mediaDevices.getUserMedia({audio:true});
        if (!picker.open) {
            release();
            recordButton.disabled = false;
            micStatus.textContent = '최대 10초 · 이 브라우저에만 저장';
            return;
        }
        const capture = new MediaRecorder(stream);
        const chunks = [];
        capture.ondataavailable = event => chunks.push(event.data);
        capture.onerror = () => {
            capture.onstop = null;
            release();
            recordButton.disabled = false;
            micStatus.textContent = '녹음 오류 · 다시 시도하세요.';
        };
        capture.onstop = async () => {
            recordButton.disabled = true;
            release();
            micStatus.textContent = '녹음 저장 중…';
            try {
                const blob = new Blob(chunks, {type: chunks[0]?.type || capture.mimeType});
                audioCtx ??= new AudioContext();
                const buffer = await audioCtx.decodeAudioData(await blob.arrayBuffer());
                const clip = {id: crypto.randomUUID(), name:'녹음 ' + new Date().toLocaleTimeString('ko-KR'), blob};
                await clips('put', clip);
                const sample = addClip(clip);
                buffers.set(sample, buffer);
                loads.set(sample, Promise.resolve());
                category.value = recordingsGroup;
                query.value = '';
                renderBank();
                micStatus.textContent = '저장 완료 · 음표를 선택한 뒤 적용하세요.';
                if (picker.open) await audition(sample);
            } catch {
                micStatus.textContent = '저장 실패 · 녹음 길이와 저장 공간을 확인하세요.';
            } finally {
                recordButton.disabled = false;
            }
        };
        capture.start();
        recorder = capture;
        recordButton.disabled = false;
        recordButton.textContent = '■ 녹음 종료';
        const start = performance.now();
        micStatus.textContent = '녹음 중 · 0 / 10초';
        timer = setInterval(() => {
            const seconds = Math.floor((performance.now() - start) / 1000);
            if (seconds >= 10 && capture.state === 'recording') capture.stop();
            else micStatus.textContent = '녹음 중 · ' + seconds + ' / 10초';
        }, 100);
    } catch {
        release();
        recordButton.disabled = false;
        micStatus.textContent = '마이크에 접근할 수 없어요. 권한과 입력 장치를 확인하세요.';
    }
};

byId('discard').onclick = async () => {
    const sample = candidate;
    if (tracks.some(t => t.notes.concat(session?.previous.get(t) || []).some(n => n.sample === sample))) {
        micStatus.textContent = '트랙에서 사용 중이에요. 쉼표를 포함해 다른 소리로 교체한 뒤 삭제하세요.';
        return;
    }
    if (!confirm(sample.name + ' 녹음을 삭제할까요?')) return;
    studio.inert = true;
    try {
        await clips('delete', sample.id);
        samples.splice(samples.indexOf(sample), 1);
        for (const track of tracks) track.recent = track.recent.filter(s => s !== sample);
        selectNote(selected);
        saveProject();
        URL.revokeObjectURL(sample.url);
        buffers.delete(sample);
        loads.delete(sample);
        if (candidate === sample) {
            preview?.stop();
            candidate = null;
            apply.disabled = true;
            byId('discard').hidden = true;
            message.textContent = '';
        }
        category.options[0].text = '전체 ' + samples.length + '개';
        renderBank();
        micStatus.textContent = '녹음을 삭제했어요.';
    } catch {
        micStatus.textContent = '녹음을 삭제하지 못했어요.';
    } finally {
        studio.inert = false;
    }
};
initStudio();
