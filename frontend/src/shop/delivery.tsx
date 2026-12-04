import type { AddressFields, Delivery } from '../api/store'

export const emptyAddress: AddressFields = {
  address: '', city: '', state: '', postcode: '', house: '', building: '', landmark: '', phone: '',
}

type AddressLike = Pick<Delivery, 'address' | 'city' | 'state' | 'postcode' | 'house' | 'building' | 'landmark' | 'phone'>

export function addressFields({ address, city, state, postcode, house, building, landmark, phone }: AddressLike): AddressFields {
  return { address, city, state, postcode, house: house ?? '', building: building ?? '', landmark: landmark ?? '', phone: phone ?? '' }
}

export function streetLine({ house, address }: Pick<Delivery, 'house' | 'address'>) {
  return house ? house + ', ' + address : address
}

export function DeliveryAddress({ value, country }: { value: AddressLike & { name: string }; country: string }) {
  return <address className="delivery-address">
    <strong>{value.name}</strong><br />
    {streetLine(value)}<br />
    {value.building && <>{value.building}<br /></>}
    {[value.city, value.state, value.postcode, country].filter(Boolean).join(', ')}
    {value.phone && <><br /><a href={'tel:' + value.phone}>{value.phone}</a></>}
    {value.landmark && <small className="delivery-notes">Delivery notes <span>{value.landmark}</span></small>}
  </address>
}
