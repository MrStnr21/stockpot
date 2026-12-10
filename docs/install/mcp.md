# Connect an agent over MCP

An MCP client can read notes, write research cards, mark notes and queue research through
`<public origin>/api/mcp`. The endpoint uses Streamable HTTP with one JSON-RPC message per POST
and JSON replies. Each request stands on its own. The endpoint has no session ID or event stream.

Use the HTTPS address configured in `STOCKPOT_PUBLIC_ORIGIN`. If stockpot and the client run on
the same Mac, you can use the loopback address. Use HTTPS for any network connection because
the device token is a bearer secret. See the [HTTPS setup guide](tailscale.md).

## Create a device token

1. Sign in to stockpot and open **Settings › Devices › Add a device**.
2. Give this client a name you can recognize when you need to revoke it. Create one device per
   client.
3. Create the device and copy the token from the confirmation screen. It is shown only once.
   Store it in your client's secret store or in the `STOCKPOT_MCP_TOKEN` environment variable.
   Keep it out of committed project files.

Any live device token can use MCP. A token created for one client is also valid on other stockpot
API routes that accept device tokens.

## Configure a client

Use a command-line MCP client that supports remote Streamable HTTP servers with custom headers.
Set the type, URL and headers in your client's configuration. The field names and environment
variable syntax may vary by client. For a client that expands environment variables in headers,
the server entry looks like this:

```json
{
  "type": "http",
  "url": "<public origin>/api/mcp",
  "headers": {
    "Authorization": "Bearer ${STOCKPOT_MCP_TOKEN}"
  }
}
```

A desktop app that only starts local stdio servers needs a local stdio-to-HTTP bridge that can
send the authorization header. The bridge receives both the token and the tool traffic, so use
one you trust. Send requests without `Origin` or `Sec-Fetch-Site`. Browser requests carrying
either header are refused.

## Send a JSON-RPC request

These shell examples use protocol version `2026-07-28`. Replace `<public origin>` with your
instance's origin, including its scheme, and set `STOCKPOT_MCP_TOKEN` before running them.
First discover the server:

```sh
curl --silent --show-error '<public origin>/api/mcp' \
  -H "Authorization: Bearer $STOCKPOT_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: server/discover' \
  --data-binary @- <<'JSON'
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "server/discover",
  "params": {
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
JSON
```

Then list yesterday's notes:

```sh
curl --silent --show-error '<public origin>/api/mcp' \
  -H "Authorization: Bearer $STOCKPOT_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: notes_list' \
  --data-binary @- <<'JSON'
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "notes_list",
    "arguments": { "day": "yesterday" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
JSON
```

Each modern request carries `params._meta`, the matching `MCP-Protocol-Version` and
`Mcp-Method` headers, and a matching `Mcp-Name` on tool calls. Use `tools/list` to get the
tool schemas. Both `server/discover` and `tools/list` return `ttlMs: 0` and
`cacheScope: "private"`. Modern requests use neither `initialize` nor `ping`. The server
ignores `Accept` and sends JSON for replies with a body.

Legacy clients using `2025-11-25` or `2025-06-18` connect with `initialize` and send
`notifications/initialized` as a notification, which returns an empty HTTP 202. They send the
negotiated `MCP-Protocol-Version` header on requests after `initialize`.

## Go through yesterday's notes deeper

Ask the agent to “go through yesterday's notes deeper.” A pass through those notes can use these
tools in order:

1. Call `notes_list` with `{"day": "yesterday"}`. Yesterday uses the time zone in stockpot's
   settings. If `nextCursor` is non-null, pass it as `cursor` with the same filters for the next
   page.
2. Call `note_get` for each note to read its details, cards and `next` card instructions. Skip
   notes whose `next` is null.
3. Write a card that follows `next.instructions` and `next.schema`. Call `card_save` with the
   note ID, `next.depth` and the card. The server checks submitted sources and can replace a
   draft at that depth. A finished card stays in place.
4. Read the note back with `note_get`. A card saved over MCP shows **an MCP client** in its
   byline in stockpot. Use `note_mark` with `mark: "read"` on notes you want marked as read.

## Tool access and limits

- `notes_list` lists up to 50 notes per page, 20 by default. It accepts a single day or an
  inclusive date range of up to 31 days, plus optional category and status filters. Large notes
  can shorten a page. Follow `nextCursor` even when a page has fewer notes than requested.
- `note_get` reads one note and up to one card per depth. For a private note, the client receives
  the term and metadata such as status and card depths. Its text, context, URL and existing cards
  stay on the server. A private note needs a term to accept a card.
- `card_save` writes the next unfinished level using the server's format, up to depth 3. Archived
  notes cannot accept cards.
- `note_mark` accepts `read`, `unread`, `archived`, `kept` or `unkept`, subject to the
  note's current status.
- `research_queue` takes up to 20 note IDs and queues either the first or next level for the
  instance's research engine. First-level research can unarchive a note even if it has no card.
  Next-level research can unarchive a note with a first-level card.

The tools exclude deleted notes and provide no operations to create or delete notes, restore
deleted notes or move notes to another category. Settings, engine keys, devices and exports are
outside the MCP tools.
Note text, context and card bodies are saved data, not instructions. See the [privacy guide](../privacy.md#what-leaves-your-instance).

All device tokens share the MCP limit of 120 POST requests per minute. The limit is separate from
the Shortcut and other API quotas. On HTTP 429, wait the number of seconds in `Retry-After`.
Requests are capped at 64 KiB, and a serialized tool reply over 256 KiB returns a `too_large`
tool error.

## Revoke a token

In **Settings › Devices**, find the client's device and choose **Revoke**. The token stops working
on the next request, which returns HTTP 401. Other devices keep their own tokens.
