"""Keeps Sleeper usernames out of uvicorn's access log.

The user-leagues route carries the username in its path, and uvicorn logs every path it
serves. Usernames are never logged, so the path is rewritten before the line is printed.
"""

import logging
import re

# Everything between /sleeper/users/ and the end of the path is treated as the username, not
# just one segment: uvicorn logs the decoded path, so a username sent as "a%2Fb" shows up as
# "a/b". A final /leagues is kept, so the log still says which endpoint was called.
_USERNAME_IN_PATH = re.compile(
    r"(/sleeper/+users/)[^?]*?(/leagues/?)?(?=\?|$)",
    re.IGNORECASE,
)


def _redact(value: object) -> object:
    if not isinstance(value, str):
        return value
    return _USERNAME_IN_PATH.sub(r"\1<redacted>\2", value)


class RedactUsernames(logging.Filter):
    """Rewrites the record instead of dropping it: requests are still logged."""

    def filter(self, record: logging.LogRecord) -> bool:
        # uvicorn passes the path as one of the args, and its formatter unpacks that tuple, so
        # the tuple keeps its shape.
        if isinstance(record.args, tuple):
            record.args = tuple(_redact(arg) for arg in record.args)
        return True


_redact_usernames = RedactUsernames()


def install_access_log_redaction() -> None:
    """Safe to call more than once, and before or after uvicorn configures logging: that
    replaces a logger's handlers but leaves the filters on the logger itself alone."""
    logging.getLogger("uvicorn.access").addFilter(_redact_usernames)
