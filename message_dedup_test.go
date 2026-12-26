package main

import "testing"

func TestHistoryPreservesIdenticalMessagesWithoutUID(t *testing.T) {
	a, channel, _ := routingTestApp(t)
	history := `[
		{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00"},
		{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00"}
	]`
	added, err := a.mergeHistoryResult(channel, history)
	if err != nil || added != 2 {
		t.Fatalf("se esperaban dos mensajes, añadidos=%d error=%v", added, err)
	}
	var count, distinctUIDs int
	if err := a.db.QueryRow(`SELECT COUNT(*), COUNT(DISTINCT uid) FROM mensaje WHERE id_canal = ?`, channel).Scan(&count, &distinctUIDs); err != nil || count != 2 || distinctUIDs != 2 {
		t.Fatalf("mensajes=%d UID distintos=%d error=%v", count, distinctUIDs, err)
	}
}

func TestHistoryDeduplicatesOnlyMatchingUID(t *testing.T) {
	a, channel, other := routingTestApp(t)
	history := `[
		{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00","uid":"one"},
		{"sender":"Ana","body":"hola","kind":"text","time":"2026-12-25 12:00:00","uid":"two"}
	]`
	for _, tc := range []struct{ channel, want int }{{channel, 2}, {channel, 0}, {other, 2}} {
		added, err := a.mergeHistoryResult(tc.channel, history)
		if err != nil || added != tc.want {
			t.Fatalf("canal=%d añadidos=%d esperado=%d error=%v", tc.channel, added, tc.want, err)
		}
	}
}
