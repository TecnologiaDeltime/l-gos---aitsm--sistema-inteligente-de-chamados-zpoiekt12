import { useEffect, useState } from 'react'

/**
 * Regra de negócio (v0.0.686): um chamado aberto não pode ser resolvido, nem
 * receber lançamento de horas de log ou horas trabalhadas, sem captura.
 *
 * "Capturado" = possui `captured_by` (operador responsável via fluxo de
 * captura) OU já está em status encerrado/cancelado (histórico mantido).
 *
 * Camada frontend (UX): desabilita/bloqueia as ações ANTES de tentar. A
 * validação autoritativa vive no hook A0_capture_gate (backend).
 */
export const CAPTURE_GATE_MESSAGE =
  'Chamado não capturado: capture o chamado antes de registrar horas ou resolver.'

export const CAPTURE_GATE_MESSAGE_RESOLVE =
  'Chamado não capturado: capture o chamado antes de resolver.'

export const CAPTURE_GATE_MESSAGE_HORAS =
  'Chamado não capturado: capture o chamado antes de registrar horas.'

export interface CaptureGateTarget {
  captured_by?: string | null
  status?: string | null
}

export function isTicketCaptured(ticket?: CaptureGateTarget | null): boolean {
  if (!ticket) return true
  const status = String(ticket.status || '')
  if (status === 'Encerrado' || status === 'Cancelado') return true
  return Boolean(ticket.captured_by)
}

/** true quando a ação (resolver / lançar horas) deve ser bloqueada. */
export function isCaptureGateBlocked(ticket?: CaptureGateTarget | null): boolean {
  return !isTicketCaptured(ticket)
}

/** Mensagem de bloqueio específica por tipo de ação ('' quando liberado). */
export function captureGateMessage(
  ticket?: CaptureGateTarget | null,
  kind: 'resolve' | 'horas' = 'horas',
): string {
  if (!isCaptureGateBlocked(ticket)) return ''
  return kind === 'resolve' ? CAPTURE_GATE_MESSAGE_RESOLVE : CAPTURE_GATE_MESSAGE_HORAS
}
