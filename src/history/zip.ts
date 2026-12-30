// Store already-compressed images directly. CRC is computed one file at a time.
// A writable destination avoids holding the entire archive in browser memory.
const table = Uint32Array.from({length:256}, (_, n) => {
    let x = n;
    for (let bit = 0; bit < 8; bit++) x = (x >>> 1) ^ ((x & 1) ? 0xedb88320 : 0);
    return x;
});
function crc32(bytes: Uint8Array) {
    let crc = -1;
    for (const b of bytes) crc = (crc >>> 8) ^ table[(crc ^ b) & 255];
    return (crc ^ -1) >>> 0;
}

export function archive(write: (chunk: Blob) => Promise<void>, time = new Date()) {
    const central: Blob[] = [];
    let offset = 0;
    const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
    const u32 = (v: number) => [...u16(v), ...u16(v >>> 16)];
    const date = (time.getFullYear() - 1980) * 512 + (time.getMonth()+1) * 32 + time.getDate();
    const clock = time.getHours() * 2048 + time.getMinutes() * 32 + (time.getSeconds() >>> 1);

    async function add(path: string, data: Blob) {
        if (!/^(?:records|excerpts|images)\/[a-z0-9-]+\.(?:json|jpg|webp)$/.test(path)) throw new Error("备份中发现无效的文件名。");
        if (offset + data.size > 4000000000 || central.length >= 65000) throw new Error("备份过大，请分批归档。");
        const name = new TextEncoder().encode(path);
        const crc = crc32(new Uint8Array(await data.arrayBuffer()));
        const values = [
            ...u16(20), ...u16(0x800), ...u16(0), ...u16(clock), ...u16(date),
            ...u32(crc), ...u32(data.size), ...u32(data.size), ...u16(name.length), ...u16(0),
        ];
        const head = new Uint8Array([...u32(0x04034b50), ...values]);
        central.push(new Blob([new Uint8Array([
            ...u32(0x02014b50), ...u16(20), ...values, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
        ]), name]));
        const chunk = new Blob([head, name, data]);
        await write(chunk);
        offset += chunk.size;
    }
    async function finish() {
        const index = new Blob(central);
        const count = central.length;
        await write(new Blob([index, new Uint8Array([
            ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count),
            ...u32(index.size), ...u32(offset), ...u16(0),
        ])]));
    }
    return { add, finish };
}
