"use client";
import { useState } from "react";
import { newKey } from "./client";

/**
 * For a form that starts with an answer of the server. The normal way shows the last known answer first, and the new
 * one a moment later. A form would start with the old numbers and keep them. With this address the page waits for the
 * new answer.
 */
export function useFresh(path: string | null) {
  const [now] = useState(newKey);
  return path && `${path}?now=${now}`;
}
