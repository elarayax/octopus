//go:build dev

package main

import (
	"os"
	"strings"
)

// Wails WebView2 uses wails.localhost for its development asset server.
// Keep the production host guard unchanged and preserve any explicitly allowed hosts.
func init() {
	const key = "WAILS_DEV_ALLOWED_HOSTS"
	const host = "wails.localhost"
	allowed := os.Getenv(key)
	for _, entry := range strings.Split(allowed, ",") {
		if strings.EqualFold(strings.TrimSpace(entry), host) {
			return
		}
	}
	if strings.TrimSpace(allowed) != "" {
		allowed += ","
	}
	_ = os.Setenv(key, allowed+host)
}
