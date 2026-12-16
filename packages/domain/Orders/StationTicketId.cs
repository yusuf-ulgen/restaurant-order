using RestaurantOrder.Domain.Common;

namespace RestaurantOrder.Domain.Orders;

/// <summary>
/// Strongly-typed identifier for a StationTicket aggregate.
/// </summary>
public readonly record struct StationTicketId : IComparable<StationTicketId>
{
    public Guid Value { get; }

    public StationTicketId(Guid value)
    {
        if (value == Guid.Empty)
        {
            throw new DomainException("StationTicketId cannot be empty.");
        }

        Value = value;
    }

    public static StationTicketId New() => new(Guid.NewGuid());
    public static StationTicketId From(Guid value) => new(value);

    public int CompareTo(StationTicketId other) => Value.CompareTo(other.Value);
    public override string ToString() => Value.ToString();

    public static implicit operator Guid(StationTicketId id) => id.Value;
}
