-- Faixas editáveis da comissão do gestor. O limite superior é exclusivo.

CREATE TABLE IF NOT EXISTS public.comissao_gestor_faixas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  margem_minima numeric(8, 4),
  margem_maxima numeric(8, 4),
  comissao_percentual numeric(8, 4) NOT NULL CHECK (comissao_percentual >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  CONSTRAINT comissao_gestor_faixas_limites_check CHECK (
    margem_minima IS NOT NULL
    OR margem_maxima IS NOT NULL
  ),
  CONSTRAINT comissao_gestor_faixas_intervalo_check CHECK (
    margem_maxima IS NULL
    OR margem_minima IS NULL
    OR margem_maxima > margem_minima
  )
);

COMMENT ON TABLE public.comissao_gestor_faixas IS
  'Faixas da comissão do gestor. margem_minima entra; margem_maxima não entra. NULL no início é sem piso; NULL no fim é sem teto.';

DROP TRIGGER IF EXISTS comissao_gestor_faixas_set_updated_at ON public.comissao_gestor_faixas;
CREATE TRIGGER comissao_gestor_faixas_set_updated_at
  BEFORE UPDATE ON public.comissao_gestor_faixas
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.comissao_gestor_faixas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.comissao_gestor_faixas FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.comissao_gestor_faixas TO authenticated;

DROP POLICY IF EXISTS "comissao_gestor_faixas_gestor" ON public.comissao_gestor_faixas;
CREATE POLICY "comissao_gestor_faixas_gestor"
  ON public.comissao_gestor_faixas
  FOR ALL
  TO authenticated
  USING ((SELECT public.is_gestor()))
  WITH CHECK ((SELECT public.is_gestor()));

INSERT INTO public.comissao_gestor_faixas (margem_minima, margem_maxima, comissao_percentual)
SELECT *
FROM (
  VALUES
    (NULL::numeric, 3::numeric, 0::numeric),
    (3, 4, 0.200),
    (4, 5, 0.250),
    (5, 6, 0.300),
    (6, 7, 0.350),
    (7, NULL::numeric, 0.400)
) AS padrao (margem_minima, margem_maxima, comissao_percentual)
WHERE NOT EXISTS (SELECT 1 FROM public.comissao_gestor_faixas);
