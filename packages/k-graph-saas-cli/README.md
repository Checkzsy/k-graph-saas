# @kris/k-graph-saas

k-graph-saas Public v1 command-line client. Requires Node.js 22 or newer.

Build from the repository root and install the local tarball. See the [CLI guide](../../docs/intro/cli.md#安装) for configuration and usage:

```bash
cd packages/k-graph-saas-cli
npm ci
npm pack
npm install --global ./kris-k-graph-saas-0.1.0.tgz
k-graph-saas remote add production https://example.com
k-graph-saas remote use production
k-graph-saas login
k-graph-saas agent list
k-graph-saas chat --agent default-chatbot
k-graph-saas kb query --kb-id <id> "your question"
```

Configuration is stored at `~/.k-graph-saas/config.json` with restrictive file permissions. The CLI supports authentication, Public Agent/Session APIs, terminal chat, attachments, SSE observation, and knowledge-base retrieval. The `thread` commands operate on Public Sessions. Eval, Langfuse, and administration APIs are not included.

Upload a draft before sending a file attachment. Uploading does not create a Session or write to its Workdir. Read the returned `id` and pass it with a message:

```bash
k-graph-saas file upload ./report.pdf --mime-type application/pdf
k-graph-saas thread send <session-id> "Summarize the report" --file-id <returned-id>
k-graph-saas file show <draft-id>
k-graph-saas file delete <unsubmitted-draft-id>
```

For inline vision input, `thread send --image-url` accepts a complete `data:image/png;base64,...` URL. It preserves the MIME type and does not call private image preprocessing. Draft expiry, submission and recovery follow the [Public API contract](../../docs/advanced/agents-public-api.md#图片与文件附件).

Lists and history are pages: use `--limit`, `--order` and the returned `last_id` as `--after`. Turn lists include work that produced no message.

```bash
k-graph-saas thread list --limit 20
k-graph-saas thread history <session-id> --limit 20 --after <last-id>
k-graph-saas thread turns <session-id>
k-graph-saas thread send <session-id> "Continue" --idempotency-key <saved-key>
k-graph-saas thread receipt <session-id> <saved-key>
k-graph-saas thread input <session-id> <input-id>
k-graph-saas thread turn <session-id> <turn-id>
```

`send` prints its key before submitting. If the response is lost, it first reads the same key's receipt; retry the original command with that key when reception remains unknown. Input identifies the consumed Turn. Interactive chat reconnects with its cursor and reads that Turn's persistent output, including when no text delta was received. A closed stream or another Turn's completion does not finish the current request. User answers and approvals can continue in the Web interface; cooperation waits remain observed by chat.
