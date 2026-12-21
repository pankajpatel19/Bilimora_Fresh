ALTER TABLE "OrderItem"
    DROP CONSTRAINT "OrderItem_piece_quantity_integer_check";

ALTER TABLE "OrderItem"
    ADD CONSTRAINT "OrderItem_whole_unit_quantity_integer_check"
    CHECK ("unit" NOT IN ('PIECE', 'BUNCH') OR "quantity" = trunc("quantity"));
