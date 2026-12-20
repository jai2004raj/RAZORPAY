"""Structured logging setup for RecoverAI backend."""

import logging
import sys


def configure_logging(debug: bool = False) -> logging.Logger:
    """Configure application-wide structured console logging."""
    level = logging.DEBUG if debug else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
        handlers=[logging.StreamHandler(sys.stdout)],
        force=True,
    )
    return logging.getLogger("recoverai")


logger = configure_logging()
