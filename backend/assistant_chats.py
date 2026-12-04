import json
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import HTTPException

SCHEMA = """
CREATE TABLE IF NOT EXISTS assistant_chats (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assistant_chat_owner ON assistant_chats(owner, updated_at DESC);
CREATE TABLE IF NOT EXISTS assistant_turns (
    id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assistant_turn_chat ON assistant_turns(chat_id);
"""


def list_chats(connection, owner):
    rows = connection.execute(
        "SELECT id, title, updated_at FROM assistant_chats WHERE owner = ? ORDER BY updated_at DESC, id DESC",
        (owner,),
    )
    return [dict(row) for row in rows]


def create_chat(connection, owner):
    if connection.execute("SELECT count(*) FROM assistant_chats WHERE owner = ?", (owner,)).fetchone()[0] >= 50:
        raise HTTPException(409, "You have 50 saved chats. Delete one to start another.")
    chat = {"id": str(uuid4()), "title": "New chat", "updated_at": datetime.now(UTC).isoformat()}
    connection.execute(
        "INSERT INTO assistant_chats (id, owner, title, updated_at) VALUES (?, ?, ?, ?)",
        (chat["id"], owner, chat["title"], chat["updated_at"]),
    )
    return chat


def require_chat(connection, owner, chat_id):
    row = connection.execute(
        "SELECT id, title, updated_at FROM assistant_chats WHERE id = ? AND owner = ?", (chat_id, owner),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Chat not found.")
    return dict(row)


def read_turns(connection, chat_id):
    rows = connection.execute(
        "SELECT id, payload FROM assistant_turns WHERE chat_id = ? ORDER BY rowid", (chat_id,),
    )
    return [{"id": row["id"], **json.loads(row["payload"])} for row in rows]


def recent_shopping_questions(connection, chat_id):
    rows = connection.execute(
        """SELECT json_extract(payload, '$.question') FROM assistant_turns
           WHERE chat_id = ? AND json_extract(payload, '$.source') IN ('ai', 'catalog')
           ORDER BY rowid DESC LIMIT 4""", (chat_id,),
    ).fetchall()
    return [row[0] for row in reversed(rows) if isinstance(row[0], str)]


def save_turn(connection, owner, chat_id, question, country, reply):
    chat = require_chat(connection, owner, chat_id)
    if connection.execute("SELECT count(*) FROM assistant_turns WHERE chat_id = ?", (chat_id,)).fetchone()[0] >= 100:
        raise HTTPException(409, "This chat has reached 100 replies. Start a new chat to continue.")
    turn_id = str(uuid4())
    data = {**reply, "question": question, "country": country}
    connection.execute("INSERT INTO assistant_turns VALUES (?, ?, ?)", (turn_id, chat_id, json.dumps(data)))
    if chat["title"] == "New chat":
        chat["title"] = " ".join(question.split())[:70]
    chat["updated_at"] = datetime.now(UTC).isoformat()
    connection.execute(
        "UPDATE assistant_chats SET title = ?, updated_at = ? WHERE id = ? AND owner = ?",
        (chat["title"], chat["updated_at"], chat_id, owner),
    )
    return {**reply, "turn_id": turn_id, "chat": chat}


def delete_chat(connection, owner, chat_id):
    require_chat(connection, owner, chat_id)
    connection.execute("DELETE FROM assistant_turns WHERE chat_id = ?", (chat_id,))
    connection.execute("DELETE FROM assistant_chats WHERE id = ? AND owner = ?", (chat_id, owner))
