import { supabase } from '../config/supabase';
import type { Medicine } from '../context/MedicineContext';

// Match the snake_case columns in supabase_schema.sql in both directions.
function toRow(uid: string, med: Medicine) {
  return {
    user_id: uid, id: med.id, name: med.name, dosage: med.dosage,
    frequency: med.frequency, notes: med.notes ?? null, interactions: med.interactions ?? [],
    total_quantity: med.totalQuantity, current_quantity: med.currentQuantity,
    expiry_date: med.expiryDate, time_to_take: med.timeToTake ?? [], created_at: med.createdAt,
  };
}

function fromRow(row: ReturnType<typeof toRow>): Medicine {
  return {
    id: row.id, name: row.name, dosage: row.dosage ?? '', frequency: row.frequency ?? '',
    notes: row.notes ?? undefined, interactions: row.interactions ?? [],
    totalQuantity: row.total_quantity, currentQuantity: row.current_quantity,
    expiryDate: row.expiry_date, timeToTake: row.time_to_take ?? [], createdAt: row.created_at,
  };
}

export async function saveMedicineToCloud(uid: string, medicine: Medicine): Promise<void> {
  const { error } = await supabase.from('medicines').upsert(toRow(uid, medicine), { onConflict: 'id' });
  if (error) console.warn('saveMedicineToCloud error:', error.message);
}

export async function deleteMedicineFromCloud(uid: string, medicineId: string): Promise<void> {
  const { error } = await supabase.from('medicines').delete().eq('id', medicineId).eq('user_id', uid);
  if (error) console.warn('deleteMedicineFromCloud error:', error.message);
}

export function subscribeMedicines(
  uid: string,
  onData: (medicines: Medicine[]) => void,
  onError: (error: Error) => void,
  revision: () => number,
): () => void {
  let request = 0;
  const refresh = async () => {
    const current = ++request;
    const start = revision();
    const { data, error } = await supabase.from('medicines').select('*')
      .eq('user_id', uid).order('created_at', { ascending: false });
    // Ignore stale fetches after a profile switch, newer request or local edit.
    if (current !== request || start !== revision()) return;
    if (error) return onError(new Error(error.message));
    onData((data ?? []).filter(row => row.user_id === uid).map(fromRow));
  };

  void refresh();
  const channel = supabase.channel('medicines:' + uid)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'medicines', filter: 'user_id=eq.' + uid,
    }, refresh)
    .subscribe();

  return () => {
    request++;
    supabase.removeChannel(channel);
  };
}
