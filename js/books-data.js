// Alles wat het grootboek nodig heeft in één keer uit de database
import { all } from './db.js';

export async function loadBooks() {
  const [rides, invoices, purchases, expenses, kmLog, books, clients] = await Promise.all(
    ['rides', 'invoices', 'purchase_invoices', 'taxi_expenses', 'km_log', 'books', 'clients'].map(s => all(s)));
  return { rides, invoices, purchases, expenses, kmLog, books, clients };
}
