export function main(): void {
    // TODO: implement JSON-RPC stdio loop for the content mapper protocol
    console.error("[httpmod] server placeholder not yet implemented");
}

// Allow running as a standalone script
if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file://").href) {
    main();
}
