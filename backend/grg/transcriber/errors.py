class TranscribeError(Exception):
    """A failure the page can explain. `kind` is a key in its translations."""

    def __init__(self, kind: str, detail: str | None = None):
        super().__init__(kind)
        self.kind = kind
        self.detail = detail
