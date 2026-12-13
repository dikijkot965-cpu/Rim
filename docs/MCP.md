# RIM MCP v1

RIM exposes a stateless Model Context Protocol endpoint over HTTP POST.

## Endpoint

`https://xxvcsaomkyknudoaixbs.supabase.co/functions/v1/rim-mcp`

In RIM open **Settings → MCP-подключения и разрешения**, create a connection, choose only the scopes required by the client, and copy the token. The raw token is shown once; the database stores only its SHA-256 hash.

Example MCP client configuration:

```json
{
  "mcpServers": {
    "rim": {
      "url": "https://xxvcsaomkyknudoaixbs.supabase.co/functions/v1/rim-mcp",
      "headers": {
        "Authorization": "Bearer rim_mcp_REPLACE_WITH_YOUR_TOKEN"
      }
    }
  }
}
```

Never commit a real token to Git or place it in a public issue.

## Available read-only tools

| Tool | Required scope | Data |
|---|---|---|
| `rim.identity.me` | `identity:read` | Your own profile |
| `rim.conversations.list` | `conversations:metadata:read` | Metadata of ordinary conversations you belong to |
| `rim.conversations.messages` | `messages:read` | Recent plaintext messages from ordinary conversations you belong to; secret and E2E conversations are excluded |
| `rim.finance.accounts` | `finance:read` | Your own closed-loop virtual-currency balances and reservations |
| `rim.exchange.markets` | `exchange:read` | RIM virtual-currency markets |
| `rim.exchange.order_book` | `exchange:read` | Aggregated order book and recent public trades |
| `rim.exchange.my_orders` | `exchange:read` | Your own orders |

All tools are read-only. Message bodies are exposed only when the connection has the explicit `messages:read` scope, and only for conversations the account belongs to where `is_secret=false` and `e2e_mode=off`; encrypted message rows are excluded. Secret conversations and E2E conversations are always excluded. MCP does not expose ciphertext, message sending, transfers, issuance or order placement.

## Token lifecycle and limits

- Up to 10 active connections per RIM account.
- Expiry from 1 to 365 days.
- Rotate or revoke any connection from the same settings screen.
- 60 requests per minute per connection.
- Tool calls are audited without storing arguments or message content.
- Missing scope returns a tool error; it does not widen permissions.

## Authentication status

Version 1 uses RIM-managed scoped bearer tokens. It is not a full OAuth 2.1 authorization server and does not yet provide OAuth authorization-code/PKCE discovery or dynamic client registration. Those are separate future work.

