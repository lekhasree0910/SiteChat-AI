#!/usr/bin/env python3
"""Setup script to create MongoDB collections, standard indexes, and Atlas Vector Search index.

Usage:
    cd backend
    python setup_mongo_index.py

If your MongoDB cluster tier requires creating Vector Search indexes through
the Atlas Web UI (or you're running local MongoDB without Atlas Search), this
script prints the exact JSON index definition to paste into Atlas.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from pymongo import ASCENDING, DESCENDING, IndexModel, MongoClient
from pymongo.errors import OperationFailure, PyMongoError
from pymongo.operations import SearchIndexModel

# Ensure backend package is importable regardless of current working directory
_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.config import get_settings
from app.db.vector_search import build_vector_index_definition


def print_atlas_ui_instructions(db_name: str, index_name: str, definition: dict) -> None:
    print("\n" + "=" * 72)
    print("MongoDB Atlas Vector Search Index - Manual UI Configuration")
    print("=" * 72)
    print(f"Database   : {db_name}")
    print("Collection : chunks")
    print(f"Index Name : {index_name}")
    print("Index Type : Vector Search (JSON Editor)")
    print("\nPaste the following JSON definition:\n")
    print(json.dumps(definition, indent=2))
    print("\nSteps in MongoDB Atlas:")
    print("  1. Open your cluster -> 'Atlas Search' (or 'Search & Vector Search').")
    print("  2. Click 'Create Search Index' -> 'Atlas Vector Search' -> 'JSON Editor'.")
    print(f"  3. Select database '{db_name}' and collection 'chunks'.")
    print(f"  4. Set Index Name to '{index_name}'.")
    print("  5. Paste the JSON above and click 'Next' -> 'Create Search Index'.")
    print("  6. Wait until status changes to 'Active' / 'Ready'.")
    print("=" * 72 + "\n")


def main() -> int:
    settings = get_settings()
    definition = build_vector_index_definition(settings.embedding_dimensions)

    print(f"Connecting to MongoDB database '{settings.mongodb_db_name}'...")
    try:
        client = MongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=10000)
        client.admin.command("ping")
        print("OK: Connected to MongoDB.")
    except PyMongoError as exc:
        print(f"ERROR: Could not connect to MongoDB: {exc}")
        print("Verify MONGODB_URI in your .env file and IP allowlist in Atlas.")
        print_atlas_ui_instructions(settings.mongodb_db_name, settings.vector_index_name, definition)
        return 1

    db = client[settings.mongodb_db_name]

    # Ensure collections exist before creating search indexes (required by Atlas)
    existing_collections = set(db.list_collection_names())
    for name in ("sites", "chunks", "conversations"):
        if name not in existing_collections:
            db.create_collection(name)
            print(f"OK: Created collection '{name}'.")
        else:
            print(f"OK: Collection '{name}' already exists.")

    # Ensure standard B-tree indexes
    db["sites"].create_indexes(
        [
            IndexModel([("url", ASCENDING)], unique=True, name="idx_sites_url_unique"),
            IndexModel([("domain", ASCENDING)], name="idx_sites_domain"),
            IndexModel([("updated_at", DESCENDING)], name="idx_sites_updated_desc"),
        ]
    )
    db["chunks"].create_indexes(
        [
            IndexModel(
                [("site_id", ASCENDING), ("chunk_index", ASCENDING)],
                name="idx_chunks_site_chunk",
            ),
            IndexModel(
                [("site_id", ASCENDING), ("source_url", ASCENDING)],
                name="idx_chunks_site_url",
            ),
            IndexModel(
                [("site_id", ASCENDING), ("content_hash", ASCENDING)],
                name="idx_chunks_site_hash",
            ),
        ]
    )
    db["conversations"].create_indexes(
        [
            IndexModel(
                [("session_id", ASCENDING)],
                unique=True,
                name="idx_conversations_session_unique",
            ),
            IndexModel(
                [("site_id", ASCENDING), ("updated_at", DESCENDING)],
                name="idx_conversations_site_updated",
            ),
        ]
    )
    print("OK: Standard indexes verified on sites, chunks, and conversations.")

    chunks = db["chunks"]

    # Check if vector search index already exists
    try:
        existing_search = list(chunks.list_search_indexes(name=settings.vector_index_name))
        if existing_search:
            idx = existing_search[0]
            status = idx.get("status", "UNKNOWN")
            queryable = idx.get("queryable", False)
            print(
                f"OK: Vector Search index '{settings.vector_index_name}' already exists "
                f"(status={status}, queryable={queryable})."
            )
            return 0
    except OperationFailure as exc:
        print(
            f"\nINFO: Programmatic search index listing is not supported on this cluster ({exc})."
        )
        print_atlas_ui_instructions(settings.mongodb_db_name, settings.vector_index_name, definition)
        return 0

    # Create Vector Search index programmatically
    print(f"Creating Atlas Vector Search index '{settings.vector_index_name}'...")
    model = SearchIndexModel(
        name=settings.vector_index_name,
        type="vectorSearch",
        definition=definition,
    )

    try:
        result_name = chunks.create_search_index(model=model)
        print(f"OK: Requested creation of Vector Search index '{result_name}'.")
        print("Waiting up to 60 seconds for index to become queryable...")

        for attempt in range(12):
            time.sleep(5)
            indexes = list(chunks.list_search_indexes(name=settings.vector_index_name))
            if indexes:
                status = str(indexes[0].get("status", "PENDING")).upper()
                queryable = bool(indexes[0].get("queryable", False))
                print(f"  [{attempt + 1}/12] status={status}, queryable={queryable}")
                if queryable or status == "READY":
                    print(f"SUCCESS: Vector Search index '{settings.vector_index_name}' is READY!")
                    return 0

        print(
            "\nINFO: Index creation is still building in the background on Atlas. "
            "Check progress in the Atlas UI."
        )
        return 0
    except OperationFailure as exc:
        print(f"\nWARNING: Could not create Vector Search index programmatically: {exc}")
        print_atlas_ui_instructions(settings.mongodb_db_name, settings.vector_index_name, definition)
        return 0
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
