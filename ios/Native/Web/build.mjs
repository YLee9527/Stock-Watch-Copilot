import { build } from "vite";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL(".", import.meta.url));
await build({configFile:false,publicDir:false,build:{target:"safari17",outDir:dir,emptyOutDir:false,lib:{entry:dir+"stock.ts",name:"StockInformation",formats:["iife"],fileName:()=>"stock.js"}}});
