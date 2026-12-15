export function parseRtcIceServer(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const record = value;
    const urls = record.urls;
    if (typeof urls !== 'string' && !(Array.isArray(urls) && urls.every(item => typeof item === 'string'))) {
        return undefined;
    }
    return {
        urls,
        ...(typeof record.username === 'string' ? { username: record.username } : {}),
        ...(typeof record.credential === 'string' ? { credential: record.credential } : {}),
    };
}
export function parseRtcIceServers(values) {
    if (!Array.isArray(values))
        return [];
    const servers = [];
    for (const item of values) {
        const parsed = parseRtcIceServer(item);
        if (parsed !== undefined)
            servers.push(parsed);
    }
    return servers;
}
//# sourceMappingURL=ice-servers.js.map