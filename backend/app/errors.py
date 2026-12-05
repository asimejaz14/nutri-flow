from fastapi import HTTPException, status


class NotFound(HTTPException):
    def __init__(self, what: str = "Item"):
        super().__init__(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found.")


class BadRequest(HTTPException):
    def __init__(self, detail: str):
        super().__init__(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


class Conflict(HTTPException):
    def __init__(self, detail: str):
        super().__init__(status_code=status.HTTP_409_CONFLICT, detail=detail)


class Forbidden(HTTPException):
    def __init__(self, detail: str = "You can't change this item."):
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
