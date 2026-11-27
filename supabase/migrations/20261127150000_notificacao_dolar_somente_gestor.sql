-- Cotação do dólar: só o gestor recebe a notificação e o push.
-- O recálculo de preço em cotacoes_moeda não muda.
-- Histórico já gravado para consultor deixa de ser legível por ele.

CREATE OR REPLACE FUNCTION public.notify_consultores_exchange_rate_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (recipient_id, sender_id, type, title, body)
  SELECT
    p.id,
    NEW.criado_por,
    'exchange_rate_changed'::public.notification_type,
    'Valor do dólar atualizado',
    format(
      'Nova cotação de %s: R$ %s. Vigência: %s.',
      upper(trim(NEW.moeda_origem)),
      trim(to_char(NEW.taxa_conversao, 'FM999999990D000000')),
      to_char(NEW.data_vigencia AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    )
  FROM public.profiles p
  WHERE p.role = 'gestor'::public.user_role;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.notify_consultores_exchange_rate_changed() IS
  'Nome histórico. Após INSERT em cotacoes_moeda, avisa os gestores. Consultor não entra.';

REVOKE ALL ON FUNCTION public.notify_consultores_exchange_rate_changed() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND (
      type IS DISTINCT FROM 'exchange_rate_changed'::public.notification_type
      OR (SELECT public.is_gestor())
    )
  );

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (
    recipient_id = (SELECT auth.uid())
    AND (
      type IS DISTINCT FROM 'exchange_rate_changed'::public.notification_type
      OR (SELECT public.is_gestor())
    )
  )
  WITH CHECK (
    recipient_id = (SELECT auth.uid())
    AND (
      type IS DISTINCT FROM 'exchange_rate_changed'::public.notification_type
      OR (SELECT public.is_gestor())
    )
  );

CREATE OR REPLACE FUNCTION notificacoes.enqueue_web_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enabled boolean;
  v_delivery_id uuid;
  v_url text;
  v_key text;
  v_apikey text;
BEGIN
  IF NEW.type::text = 'exchange_rate_changed'
     AND NOT EXISTS (
       SELECT 1
       FROM public.profiles p
       WHERE p.id = NEW.recipient_id
         AND p.role = 'gestor'::public.user_role
     ) THEN
    RETURN NEW;
  END IF;

  SELECT t.enabled
  INTO v_enabled
  FROM public.push_event_types t
  WHERE t.event_type = NEW.type::text;

  IF NOT COALESCE(v_enabled, false) THEN
    RETURN NEW;
  END IF;

  BEGIN
    INSERT INTO public.push_deliveries (notification_id, recipient_id)
    VALUES (NEW.id, NEW.recipient_id)
    ON CONFLICT (notification_id) DO NOTHING
    RETURNING id INTO v_delivery_id;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'enqueue_web_push insert: %', SQLERRM;
      RETURN NEW;
  END;

  IF v_delivery_id IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT s.decrypted_secret
    INTO v_url
    FROM vault.decrypted_secrets s
    WHERE s.name = 'push_function_url'
    LIMIT 1;

    SELECT s.decrypted_secret
    INTO v_key
    FROM vault.decrypted_secrets s
    WHERE s.name = 'push_dispatch_key'
    LIMIT 1;

    SELECT s.decrypted_secret
    INTO v_apikey
    FROM vault.decrypted_secrets s
    WHERE s.name = 'push_apikey'
    LIMIT 1;

    IF v_url IS NULL OR v_key IS NULL THEN
      UPDATE public.push_deliveries
      SET
        last_error = 'push_dispatch_not_configured',
        next_attempt_at = now() + interval '15 minutes'
      WHERE id = v_delivery_id;
      RETURN NEW;
    END IF;

    v_url := btrim(v_url);
    v_key := btrim(v_key);
    v_apikey := btrim(v_apikey);
    IF v_apikey IS NULL OR v_apikey = '' THEN
      v_apikey := v_key;
    END IF;

    IF v_url !~ '^https?://' OR length(v_key) < 20 OR length(v_apikey) < 20 THEN
      UPDATE public.push_deliveries
      SET
        last_error = 'push_dispatch_not_configured',
        next_attempt_at = now() + interval '15 minutes'
      WHERE id = v_delivery_id;
      RAISE WARNING 'enqueue_web_push: segredo de dispatch inválido';
      RETURN NEW;
    END IF;

    PERFORM net.http_post(
      url := v_url,
      body := jsonb_build_object('notification_id', NEW.id),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_key,
        'apikey', v_apikey
      ),
      timeout_milliseconds := 10000
    );
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'enqueue_web_push http: %', SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION notificacoes.enqueue_web_push() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION notificacoes.poll_notifications(
  p_since timestamptz,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  recipient_id uuid,
  sender_id uuid,
  simulation_id uuid,
  type text,
  title text,
  body text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, notificacoes
AS $$
  SELECT
    n.id,
    n.recipient_id,
    n.sender_id,
    n.simulation_id,
    n.type::text,
    n.title,
    n.body,
    n.created_at
  FROM public.notifications n
  WHERE n.type::text IN (
      'exchange_rate_changed',
      'price_list_changed',
      'simulation_approved',
      'simulation_gestor_updated',
      'pedido_fields_updated',
      'approval_request'
    )
    AND n.created_at >= p_since
    AND NOT EXISTS (
      SELECT 1
      FROM notificacoes.deliveries d
      WHERE d.notification_id = n.id
    )
    AND NOT (
      n.type::text = 'exchange_rate_changed'
      AND NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = n.recipient_id
          AND p.role = 'gestor'::public.user_role
      )
    )
  ORDER BY n.created_at, n.id
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

REVOKE ALL ON FUNCTION notificacoes.poll_notifications(timestamptz, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION notificacoes.poll_notifications(timestamptz, integer)
  TO service_role;

UPDATE public.push_deliveries d
SET status = 'skipped',
    last_error = 'exchange_rate_consultor',
    updated_at = now()
FROM public.notifications n
JOIN public.profiles p ON p.id = n.recipient_id
WHERE d.notification_id = n.id
  AND n.type = 'exchange_rate_changed'::public.notification_type
  AND p.role IS DISTINCT FROM 'gestor'::public.user_role
  AND d.status IN ('pending', 'failed', 'processing');
