// Placeholder entry point required by the wasmbrowser publish.
// The real JS API lives in ../src/index.ts and loads _framework/dotnet.js
// directly; this file is not shipped in the package.
import { dotnet } from './_framework/dotnet.js'
const { runMain } = await dotnet.create();
runMain();
