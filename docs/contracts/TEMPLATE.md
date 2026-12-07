# Contract <prompt>-<n>: <feature>

Plan tasks: <IDs>
Status: draft | agreed (<date>, by Franco) | changed (<date>, <why>)
Migration number reserved: 00NN (or none)

## Function: public.<name>(<arguments with types>)

Who may call: <roles; what the database refuses>
Returns: <columns and types, or the JSON shape>
Errors: forbidden | invalid | rule | not-found, and the "AQS: " messages shown to people
Empty and edge cases: <what comes back when there is nothing; limits such as at most 200 ids>
pgTAP contract check: <test file and test name>

## Table or view columns the frontend reads directly (if any)

<table>: <columns>

## Edge Function: <name> (if any)

Request: <body fields>
Response: <fields>
Errors: <kinds and HTTP statuses>
Caller check: <session, or shared secret for background functions>

## Screens that use it

<routes>

## Evidence

Sandbox: <pgTAP run, counts>
Staging: <check, date> (only when the plan requires real-service proof)
