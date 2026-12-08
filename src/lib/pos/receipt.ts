import type { BookingDetailRecord } from '@/lib/services/bookings';
import { formatCurrency } from '@/lib/utils';

export function normalizeWhatsAppPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function buildWhatsAppTicketUrl(
  booking: BookingDetailRecord,
  operatorName: string,
  currency = 'INR',
): string {
  const activePassengers = booking.passengers.filter(
    (p) => p.status === 'CONFIRMED',
  );
  const displayPassengers =
    activePassengers.length > 0 ? activePassengers : booking.passengers;

  const primaryPhone = displayPassengers[0]?.phone ?? '';
  const waPhone = normalizeWhatsAppPhone(primaryPhone);
  const seatsSummary = displayPassengers
    .map((p) => `${p.seatCode} (${p.name})`)
    .join(', ');
  const boarding = displayPassengers[0]?.boardingPoint ?? booking.fromCity;
  const dropping = displayPassengers[0]?.droppingPoint ?? booking.toCity;

  const lines = [
    `*${operatorName} — Bus Ticket*`,
    `PNR: *${booking.pnr}*`,
    `Status: ${booking.status}`,
    `Route: ${booking.routeName}`,
    `Journey: ${booking.fromCity} → ${booking.toCity}`,
    `Travel Date: ${booking.travelDate} | Bus: ${booking.busNumber}`,
    `Seats: ${seatsSummary}`,
    `Boarding: ${boarding}`,
    `Dropping: ${dropping}`,
    `Total Fare: ${formatCurrency(booking.totalFare, currency)} (incl. GST ${formatCurrency(booking.gstAmount, currency)})`,
  ];

  const encoded = encodeURIComponent(lines.join('\n'));
  return waPhone
    ? `https://wa.me/${waPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
