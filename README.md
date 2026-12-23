# httpmod

**TypeScript content mapper for `.http` files.**

Import REST Client / JetBrains HTTP files as fully typed API clients, with type-checking that stays offline.

```ts
import { getUser } from "./api.http";

const user = await getUser({ id: 1 });
//    ^? User fully typed
```

## Status

Early development. The content mapper protocol and TypeScript APIs are still evolving

## License

MIT
