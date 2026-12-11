export class RemoteClientError extends Error {
    code;
    constructor(code, message, options) {
        super(message, options);
        this.code = code;
        this.name = 'RemoteClientError';
    }
}
//# sourceMappingURL=errors.js.map