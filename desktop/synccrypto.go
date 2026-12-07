package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
)

// End-to-end encryption for LAN sync; must match src/lib/syncCrypto.js.
//
// The pairing token (shown only in the QR code) is the shared secret. An
// AES-256-GCM key is derived from it with HKDF-SHA256, and each request and
// response is sent as {"v":2,"iv":"…","data":"…"} (standard base64), with
// different associated data per direction.

const envelopeVersion = 2

var (
	hkdfSalt    = []byte("ayame-sync")
	hkdfInfo    = "ayame-sync v2 aes-256-gcm"
	aadRequest  = []byte("ayame-sync:request")
	aadResponse = []byte("ayame-sync:response")

	errBadEnvelope = errors.New("not an encrypted sync message")
)

type envelope struct {
	V    int    `json:"v"`
	IV   string `json:"iv"`
	Data string `json:"data"`
}

func syncCipher(token string) (cipher.AEAD, error) {
	key, err := hkdf.Key(sha256.New, []byte(token), hkdfSalt, hkdfInfo, 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// openEnvelope decrypts a request or response body; any tampering, or a
// different pairing token, makes it fail.
func openEnvelope(token string, body, aad []byte) ([]byte, error) {
	var env envelope
	if err := json.Unmarshal(body, &env); err != nil || env.V != envelopeVersion || env.IV == "" || env.Data == "" {
		return nil, errBadEnvelope
	}
	iv, err := base64.StdEncoding.DecodeString(env.IV)
	if err != nil {
		return nil, errBadEnvelope
	}
	data, err := base64.StdEncoding.DecodeString(env.Data)
	if err != nil {
		return nil, errBadEnvelope
	}
	aead, err := syncCipher(token)
	if err != nil {
		return nil, err
	}
	if len(iv) != aead.NonceSize() {
		return nil, errBadEnvelope
	}
	return aead.Open(nil, iv, data, aad)
}

// sealEnvelope encrypts plaintext JSON under a fresh random nonce.
func sealEnvelope(token string, plaintext, aad []byte) ([]byte, error) {
	aead, err := syncCipher(token)
	if err != nil {
		return nil, err
	}
	iv := make([]byte, aead.NonceSize())
	if _, err := rand.Read(iv); err != nil {
		return nil, err
	}
	return json.Marshal(envelope{
		V:    envelopeVersion,
		IV:   base64.StdEncoding.EncodeToString(iv),
		Data: base64.StdEncoding.EncodeToString(aead.Seal(nil, iv, plaintext, aad)),
	})
}
