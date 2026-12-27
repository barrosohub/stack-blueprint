import structlog
from fastapi import FastAPI

log = structlog.stdlib.get_logger(__name__)
app = FastAPI(max_body_size=1024 * 1024)
