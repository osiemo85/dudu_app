"""Mkulima AI: a self-contained help assistant answering from admin-uploaded PDFs.

The package owns its schema, storage, retrieval, agent and routes. Its only
dependencies on the rest of the app are the shared settings, database
connection and account checks. Remove the router include, the schema call in
`app.main` and the migration to take it out.
"""
