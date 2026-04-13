from __future__ import annotations

import os

import asyncpg
import httpx


async def send_alerts(pool: asyncpg.Pool, new_events: list[dict]) -> None:
    webhook = os.environ.get("SLACK_WEBHOOK_URL")
    if not webhook or not new_events:
        return

    async with pool.acquire() as conn:
        async with httpx.AsyncClient(timeout=10) as client:
            for event in new_events:
                existing = await conn.fetchval(
                    """
                    SELECT id FROM alert_log
                    WHERE event_id = $1 AND channel = 'slack'
                    """,
                    event["event_id"],
                )
                if existing:
                    continue

                if event["event"] == "listed":
                    text = (
                        f":rotating_light: *LISTED* - `{event['target']}` is now "
                        f"on *{event['rbl']}*"
                    )
                    if event.get("response"):
                        text += f"\nResponse: `{event['response']}`"
                    text += "\nCheck delist options immediately."
                else:
                    text = (
                        f":white_check_mark: *RESOLVED* - `{event['target']}` "
                        f"has been removed from *{event['rbl']}*"
                    )

                response = await client.post(webhook, json={"text": text})
                response.raise_for_status()
                await conn.execute(
                    """
                    INSERT INTO alert_log (event_id, channel)
                    VALUES ($1, 'slack')
                    """,
                    event["event_id"],
                )
