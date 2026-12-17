using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantOrder.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ScopeEventSyncToTenant : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Eşitleme, henüz kaydedilmemiş küçük sıra numaralı bir olayı atlamamalıdır; bunun için yazanları bekler. Eski
            // yöntem bütün tabloyu kilitlediği için bir müşterinin isteği her restoranın sipariş kaydını durduruyordu.
            // Yeni yöntemde yazanlar işletmenin ortak kilidini alır, eşitleme o kilitten yalnızca bir an geçip sınırı okur.
            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION tenancy.operational_outbox_lock_key(p_tenant_id uuid) RETURNS bigint
                LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
                AS $$ SELECT hashtextextended('operational_outbox:' || COALESCE(p_tenant_id::text, '-'), 0) $$;

                -- İfade düzeyindedir: satır tetikleyicisi sıra numarası alındıktan sonra çalışır ve geç kalırdı.
                CREATE OR REPLACE FUNCTION tenancy.lock_operational_outbox_writer() RETURNS trigger
                LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
                BEGIN
                    PERFORM pg_advisory_xact_lock_shared(tenancy.operational_outbox_lock_key(tenancy.get_current_tenant_id()));
                    RETURN NULL;
                END; $$;
                CREATE TRIGGER trg_operational_outbox_writer BEFORE INSERT ON tenancy.operational_outbox
                    FOR EACH STATEMENT EXECUTE FUNCTION tenancy.lock_operational_outbox_writer();

                -- Dönen sıra numarasına kadar bu işletmenin bütün yazımları kesinleşmiştir. Kilitler, hata ile geri alınan
                -- alt işlemle hemen bırakılır; okuma sürerken kimse beklemez.
                CREATE OR REPLACE FUNCTION tenancy.operational_outbox_watermark(p_tenant_id uuid) RETURNS bigint
                LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                DECLARE v_last bigint;
                BEGIN
                    BEGIN
                        PERFORM pg_advisory_xact_lock(tenancy.operational_outbox_lock_key(p_tenant_id));
                        -- İşletme bağlamı olmadan yazan bakım oturumları.
                        PERFORM pg_advisory_xact_lock(tenancy.operational_outbox_lock_key(NULL));
                        SELECT last_value INTO v_last FROM tenancy.operational_outbox_sequence_number_seq;
                        RAISE EXCEPTION USING ERRCODE = 'RO001';
                    EXCEPTION WHEN SQLSTATE 'RO001' THEN NULL;
                    END;
                    RETURN v_last;
                END; $$;
                REVOKE ALL ON FUNCTION tenancy.operational_outbox_watermark(uuid) FROM PUBLIC;
                GRANT EXECUTE ON FUNCTION tenancy.operational_outbox_watermark(uuid) TO restaurant_app_runtime;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP TRIGGER IF EXISTS trg_operational_outbox_writer ON tenancy.operational_outbox;
                DROP FUNCTION IF EXISTS tenancy.lock_operational_outbox_writer();
                DROP FUNCTION IF EXISTS tenancy.operational_outbox_watermark(uuid);
                DROP FUNCTION IF EXISTS tenancy.operational_outbox_lock_key(uuid);
                """);
        }
    }
}
