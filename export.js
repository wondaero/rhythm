const mixDialog = byId('mix');
const bars = byId('bars');
const download = byId('download');
const mixInfo = byId('mixInfo');

function showLength() {
    const seconds = Number(bars.value) * 240 / Number(bpmRange.value);
    mixInfo.textContent = bpmRange.value + ' BPM · ' + seconds.toFixed(2) + '초 · 스테레오';
}

let mixVersion = 0;
byId('export').onclick = () => {
    mixVersion++;
    showLength();
    mixDialog.showModal();
};
bars.onchange = showLength;
byId('closeMix').onclick = () => mixDialog.close();

function encodeWav(buffer) {
    const bytes = buffer.length * 4;
    const view = new DataView(new ArrayBuffer(44 + bytes));
    function tag(offset, value) {
        for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    }
    tag(0, 'RIFF');
    view.setUint32(4, 36 + bytes, true);
    tag(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, bytes, true);
    for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
            const value = Math.max(-1, Math.min(1, data[i]));
            view.setInt16(44 + i * 4 + channel * 2, Math.round(value * 32767), true);
        }
    }
    return new Blob([view.buffer], {type:'audio/wav'});
}

async function renderMix(count, tempo) {
    const events = [];
    for (const track of tracks) {
        if (track.muted || !track.volume) continue;
        let tick = 0;
        for (const note of track.notes) {
            const volume = hitGain(note) * track.volume / 100;
            if (!note.rest && volume) events.push({tick, volume, sample:note.sample});
            tick += note.value;
        }
    }
    if (!events.length) return null;
    await Promise.all([...new Set(events.map(hit => hit.sample))].map(load));
    const rate = 44100;
    const seconds = 60 / tempo / 48;
    // Compensate for Web Audio compressor lookahead (6 ms).
    const latency = Math.round(rate * 0.006);
    const frames = Math.round(192 * count * seconds * rate);
    const ctx = new OfflineAudioContext(2, frames + latency, rate);
    const compressor = ctx.createDynamicsCompressor();
    compressor.connect(ctx.destination);
    const gains = new Map();
    for (let bar = 0; bar < count; bar++) {
        for (const hit of events) {
            const source = ctx.createBufferSource();
            source.buffer = buffers.get(hit.sample);
            if (!gains.has(hit.volume)) {
                const gain = ctx.createGain();
                gain.gain.value = hit.volume;
                gain.connect(compressor);
                gains.set(hit.volume, gain);
            }
            source.connect(gains.get(hit.volume));
            source.start((bar * 192 + hit.tick) * seconds);
        }
    }
    const result = await ctx.startRendering();
    return encodeWav({
        length:frames, sampleRate:rate,
        getChannelData:channel => result.getChannelData(channel).subarray(latency)
    });
}

download.onclick = async () => {
    const version = mixVersion;
    const count = Number(bars.value);
    const tempo = Number(bpmRange.value);
    download.disabled = bars.disabled = true;
    mixInfo.textContent = '음악을 만드는 중…';
    try {
        const blob = await renderMix(count, tempo);
        if (!mixDialog.open || version !== mixVersion) return;
        if (!blob) {
            mixInfo.textContent = '재생할 소리가 없어요. 음소거와 음량, 쉼표를 확인하세요.';
            return;
        }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = '한마디-' + tempo + 'bpm-' + count + 'bars.wav';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        mixInfo.textContent = '다운로드를 요청했어요. 다운로드 목록을 확인하세요.';
    } catch {
        if (!mixDialog.open || version !== mixVersion) return;
        mixInfo.textContent = '내보내지 못했어요. 음원 재생을 확인하거나 반복 횟수를 줄여 보세요.';
    } finally {
        download.disabled = bars.disabled = false;
    }
};
